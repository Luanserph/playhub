#[cfg(feature = "p2p")]
use std::collections::HashSet;
#[cfg(feature = "p2p")]
use std::io::SeekFrom;
#[cfg(feature = "p2p")]
use std::path::{Path, PathBuf};
#[cfg(feature = "p2p")]
use std::sync::Arc;
#[cfg(feature = "p2p")]
use std::time::Duration;

#[cfg(feature = "p2p")]
use axum::body::Body;
#[cfg(feature = "p2p")]
use axum::extract::State;
#[cfg(feature = "p2p")]
use axum::response::IntoResponse;
#[cfg(feature = "p2p")]
use axum::routing::get;
#[cfg(feature = "p2p")]
use axum::Router;
#[cfg(feature = "p2p")]
use bytes::Bytes;
#[cfg(feature = "p2p")]
use http::{HeaderMap, HeaderValue, StatusCode};
#[cfg(feature = "p2p")]
use librqbit::{
    AddTorrent, AddTorrentOptions, DhtSessionConfig, ManagedTorrent, Session, SessionOptions,
};
use serde::Serialize;
#[cfg(feature = "p2p")]
use tauri::Manager;
#[cfg(feature = "p2p")]
use tokio::io::{AsyncRead, AsyncReadExt, AsyncSeekExt};
#[cfg(feature = "p2p")]
use tokio::net::TcpListener;
#[cfg(feature = "p2p")]
use tokio::sync::{oneshot, Mutex};
#[cfg(feature = "p2p")]
use tokio_util::io::ReaderStream;

#[cfg(feature = "p2p")]
const CACHE_SUBDIR: &str = "torrent_stream_cache";
#[cfg(feature = "p2p")]
const METADATA_TIMEOUT_SECS: u64 = 45;

#[cfg(feature = "p2p")]
const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mkv", "webm", "avi", "mov", "m4v", "ts"];

#[cfg(feature = "p2p")]
struct ActiveTorrentStream {
    session: Arc<Session>,
    shutdown_tx: Option<oneshot::Sender<()>>,
    cache_dir: PathBuf,
}

#[cfg(feature = "p2p")]
pub struct TorrentStreamManager {
    active: Mutex<Option<ActiveTorrentStream>>,
}

#[cfg(feature = "p2p")]
impl TorrentStreamManager {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(None),
        }
    }
}

#[cfg(not(feature = "p2p"))]
pub struct TorrentStreamManager;

#[cfg(not(feature = "p2p"))]
impl TorrentStreamManager {
    pub fn new() -> Self {
        Self
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentStreamInfo {
    pub url: String,
    pub file_name: String,
    pub file_size: u64,
    pub content_type: String,
}

#[cfg(feature = "p2p")]
#[derive(Clone)]
struct HttpStreamState {
    handle: Arc<ManagedTorrent>,
    file_id: usize,
    content_type: &'static str,
}

#[cfg(feature = "p2p")]
fn infer_video_content_type(file_name: &str) -> &'static str {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mov" => "video/quicktime",
        "ts" => "video/mp2t",
        _ => "application/octet-stream",
    }
}

#[cfg(feature = "p2p")]
fn is_video_file(file_name: &str) -> bool {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    VIDEO_EXTENSIONS.contains(&ext.as_str())
}

#[cfg(feature = "p2p")]
fn sanitize_stream_filename(file_name: &str) -> String {
    let sanitized: String = file_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = sanitized.trim_matches('_');
    if trimmed.is_empty() {
        "video.mp4".to_string()
    } else {
        trimmed.to_string()
    }
}

#[cfg(feature = "p2p")]
fn resolve_cache_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Não foi possível resolver app_cache_dir: {e}"))?;
    Ok(base.join(CACHE_SUBDIR))
}

#[cfg(feature = "p2p")]
async fn stop_and_wipe_active(manager: &TorrentStreamManager, fallback_cache_dir: Option<PathBuf>) {
    let prev = {
        let mut guard = manager.active.lock().await;
        guard.take()
    };

    if let Some(mut active) = prev {
        if let Some(tx) = active.shutdown_tx.take() {
            let _ = tx.send(());
        }
        active.session.stop().await;
        drop(active.session);
        let _ = tokio::fs::remove_dir_all(&active.cache_dir).await;
    }

    if let Some(dir) = fallback_cache_dir {
        if dir.exists() {
            let _ = tokio::fs::remove_dir_all(&dir).await;
        }
    }
}

#[cfg(feature = "p2p")]
fn parse_range_header(headers: &HeaderMap, total_len: u64) -> Option<(u64, Option<u64>)> {
    let raw = headers.get(http::header::RANGE)?.to_str().ok()?;
    let range_spec = raw.strip_prefix("bytes=")?;
    let first_range = range_spec.split(',').next()?.trim();
    let (start_str, end_str) = first_range.split_once('-')?;

    if start_str.is_empty() {
        // Suffix range: bytes=-N
        let suffix_len = end_str.parse::<u64>().ok()?;
        if suffix_len == 0 || total_len == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix_len);
        return Some((start, Some(total_len)));
    }

    let start = start_str.parse::<u64>().ok()?;
    let end = if end_str.is_empty() {
        None
    } else {
        Some(end_str.parse::<u64>().ok()?.saturating_add(1).min(total_len))
    };
    Some((start, end))
}

#[cfg(feature = "p2p")]
async fn handle_http_stream(
    State(state): State<HttpStreamState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let mut file_stream = match state.handle.clone().stream(state.file_id).await {
        Ok(s) => s,
        Err(err) => {
            log::error!("[torrent_stream] Falha ao abrir FileStream: {err:#}");
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                HeaderMap::new(),
                Body::from("Stream indisponível no momento"),
            );
        }
    };

    let total_len = file_stream.len();
    let mut output_headers = HeaderMap::new();
    output_headers.insert(
        http::header::ACCEPT_RANGES,
        HeaderValue::from_static("bytes"),
    );
    output_headers.insert(
        http::header::CONTENT_TYPE,
        HeaderValue::from_static(state.content_type),
    );
    output_headers.insert(
        http::header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );

    if let Some((start, maybe_end)) = parse_range_header(&headers, total_len) {
        if start >= total_len || maybe_end.is_some_and(|end| end <= start || end > total_len) {
            if let Ok(val) = HeaderValue::from_str(&format!("bytes */{total_len}")) {
                output_headers.insert(http::header::CONTENT_RANGE, val);
            }
            return (
                StatusCode::RANGE_NOT_SATISFIABLE,
                output_headers,
                Body::empty(),
            );
        }

        let end = maybe_end.unwrap_or(total_len);
        if let Err(err) = file_stream.seek(SeekFrom::Start(start)).await {
            log::error!("[torrent_stream] Erro no seek para {start}: {err:#}");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                output_headers,
                Body::from("Falha ao posicionar leitura do stream"),
            );
        }

        let to_take = end - start;
        if let Ok(val) = HeaderValue::from_maybe_shared(Bytes::from(to_take.to_string())) {
            output_headers.insert(http::header::CONTENT_LENGTH, val);
        }
        if let Ok(val) = HeaderValue::from_maybe_shared(Bytes::from(format!(
            "bytes {}-{}/{}",
            start,
            end.saturating_sub(1),
            total_len
        ))) {
            output_headers.insert(http::header::CONTENT_RANGE, val);
        }

        let reader: Box<dyn AsyncRead + Send + Unpin> = Box::new(file_stream.take(to_take));
        let body = Body::from_stream(ReaderStream::with_capacity(reader, 65536));
        (StatusCode::PARTIAL_CONTENT, output_headers, body)
    } else {
        if let Ok(val) = HeaderValue::from_maybe_shared(Bytes::from(total_len.to_string())) {
            output_headers.insert(http::header::CONTENT_LENGTH, val);
        }
        let reader: Box<dyn AsyncRead + Send + Unpin> = Box::new(file_stream);
        let body = Body::from_stream(ReaderStream::with_capacity(reader, 65536));
        (StatusCode::OK, output_headers, body)
    }
}

#[cfg(feature = "p2p")]
#[tauri::command]
pub async fn start_torrent_stream(
    app: tauri::AppHandle,
    state: tauri::State<'_, TorrentStreamManager>,
    magnet: String,
) -> Result<TorrentStreamInfo, String> {
    let cleaned_magnet = magnet.trim().to_string();
    if cleaned_magnet.is_empty() {
        return Err("Link magnet vazio.".to_string());
    }

    let cache_dir = resolve_cache_dir(&app)?;
    stop_and_wipe_active(&state, Some(cache_dir.clone())).await;

    tokio::fs::create_dir_all(&cache_dir)
        .await
        .map_err(|e| format!("Falha ao criar pasta temporária de cache: {e}"))?;

    let session_opts = SessionOptions {
        dht: Some(DhtSessionConfig {
            bootstrap_addrs: None,
            port: None,
            persistence: None,
        }),
        fastresume: false,
        persistence: None,
        ..Default::default()
    };

    let session = Session::new_with_opts(cache_dir.clone(), session_opts)
        .await
        .map_err(|e| format!("Falha ao iniciar sessão BitTorrent: {e:#}"))?;

    let add_opts = AddTorrentOptions {
        overwrite: true,
        ..Default::default()
    };

    let add_response = tokio::time::timeout(
        Duration::from_secs(METADATA_TIMEOUT_SECS),
        session.add_torrent(AddTorrent::from_url(cleaned_magnet), Some(add_opts)),
    )
    .await
    .map_err(|_| "Tempo esgotado (45s) aguardando metadados dos peers.".to_string())?
    .map_err(|e| format!("Falha ao adicionar magnet: {e:#}"))?;

    let handle = add_response
        .into_handle()
        .ok_or_else(|| "Torrent não retornou handle gerenciável.".to_string())?;

    // Seleciona o maior arquivo de vídeo (fallback para o maior arquivo do torrent)
    let (best_file_id, file_name, file_size) = handle
        .with_metadata(|meta| {
            let mut best_video: Option<(usize, String, u64)> = None;
            let mut best_any: Option<(usize, String, u64)> = None;

            for (idx, fi) in meta.file_infos.iter().enumerate() {
                let name = fi
                    .relative_filename
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| fi.relative_filename.to_string_lossy().to_string());
                let len = fi.len;

                if best_any.as_ref().is_none_or(|b| len > b.2) {
                    best_any = Some((idx, name.clone(), len));
                }
                if is_video_file(&name) && best_video.as_ref().is_none_or(|b| len > b.2) {
                    best_video = Some((idx, name, len));
                }
            }

            best_video.or(best_any)
        })
        .map_err(|e| format!("Falha ao ler metadados do torrent: {e:#}"))?
        .ok_or_else(|| "Nenhum arquivo encontrado neste torrent.".to_string())?;

    // Prioriza apenas o arquivo de vídeo escolhido (librqbit já prioriza primeiro/último pedaço e sequencial)
    let mut only_files = HashSet::new();
    only_files.insert(best_file_id);
    if let Err(err) = session.update_only_files(&handle, &only_files).await {
        log::warn!("[torrent_stream] Aviso ao filtrar arquivo único: {err:#}");
    }

    let content_type = infer_video_content_type(&file_name);

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Falha ao abrir porta HTTP local: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Falha ao obter porta local: {e}"))?
        .port();

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let http_state = HttpStreamState {
        handle: handle.clone(),
        file_id: best_file_id,
        content_type,
    };

    let router = Router::new()
        .route("/stream", get(handle_http_stream))
        .route("/stream/{filename}", get(handle_http_stream))
        .with_state(http_state);

    tokio::spawn(async move {
        let server = axum::serve(listener, router).with_graceful_shutdown(async move {
            let _ = shutdown_rx.await;
        });
        if let Err(err) = server.await {
            log::warn!("[torrent_stream] Servidor HTTP local encerrado com erro: {err}");
        }
    });

    {
        let mut guard = state.active.lock().await;
        *guard = Some(ActiveTorrentStream {
            session,
            shutdown_tx: Some(shutdown_tx),
            cache_dir,
        });
    }

    let safe_stream_name = sanitize_stream_filename(&file_name);

    Ok(TorrentStreamInfo {
        url: format!("http://127.0.0.1:{port}/stream/{safe_stream_name}"),
        file_name,
        file_size,
        content_type: content_type.to_string(),
    })
}

#[cfg(not(feature = "p2p"))]
#[tauri::command]
pub async fn start_torrent_stream(
    _app: tauri::AppHandle,
    _state: tauri::State<'_, TorrentStreamManager>,
    _magnet: String,
) -> Result<TorrentStreamInfo, String> {
    Err(
        "PlayHub Lite: streaming P2P local não incluído nesta edição. Utilize o player Embed ou o Servidor LAN do PC."
            .to_string(),
    )
}

#[cfg(feature = "p2p")]
#[tauri::command]
pub async fn stop_torrent_stream(
    app: tauri::AppHandle,
    state: tauri::State<'_, TorrentStreamManager>,
) -> Result<(), String> {
    let cache_dir = resolve_cache_dir(&app).ok();
    stop_and_wipe_active(&state, cache_dir).await;
    Ok(())
}

#[cfg(not(feature = "p2p"))]
#[tauri::command]
pub async fn stop_torrent_stream(
    _app: tauri::AppHandle,
    _state: tauri::State<'_, TorrentStreamManager>,
) -> Result<(), String> {
    Ok(())
}

#[cfg(feature = "p2p")]
pub async fn cleanup_on_exit(app: &tauri::AppHandle) {
    let state = app.state::<TorrentStreamManager>();
    let cache_dir = resolve_cache_dir(app).ok();
    stop_and_wipe_active(&state, cache_dir).await;
}

#[cfg(not(feature = "p2p"))]
pub async fn cleanup_on_exit(_app: &tauri::AppHandle) {}
