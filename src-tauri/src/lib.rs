mod torrent_stream;

#[cfg(desktop)]
use std::fs::OpenOptions;
#[cfg(desktop)]
use std::io::Write;
#[cfg(desktop)]
use std::net::TcpStream;
#[cfg(desktop)]
use std::path::{Path, PathBuf};
#[cfg(desktop)]
use std::process::{Child, Command, Stdio};
#[cfg(desktop)]
use std::sync::Mutex;
#[cfg(desktop)]
use tauri::webview::NewWindowResponse;
use tauri::Manager;

#[cfg(all(desktop, target_os = "windows"))]
use std::os::windows::process::CommandExt;

#[cfg(all(desktop, target_os = "windows"))]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[cfg(desktop)]
struct ServerChild(Mutex<Option<Child>>);

#[cfg(desktop)]
fn resolve_server_binary(exe_dir: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let candidates = [
        exe_dir.join("playhub-server.exe"),
        exe_dir.join("playhub-server-x86_64-pc-windows-msvc.exe"),
        exe_dir
            .join("binaries")
            .join("playhub-server-x86_64-pc-windows-msvc.exe"),
    ];

    #[cfg(not(target_os = "windows"))]
    let candidates = [
        exe_dir.join("playhub-server"),
        exe_dir.join("binaries").join("playhub-server"),
    ];

    candidates.into_iter().find(|p| p.is_file())
}

#[cfg(desktop)]
fn resolve_companion_binary(exe_dir: &Path, base_name: &str) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let direct = exe_dir.join(format!("{base_name}.exe"));
        if direct.is_file() {
            return direct;
        }
        let suffixed = exe_dir.join(format!("{base_name}-x86_64-pc-windows-msvc.exe"));
        if suffixed.is_file() {
            return suffixed;
        }
        let in_binaries = exe_dir
            .join("binaries")
            .join(format!("{base_name}-x86_64-pc-windows-msvc.exe"));
        if in_binaries.is_file() {
            return in_binaries;
        }
        direct
    }

    #[cfg(not(target_os = "windows"))]
    {
        exe_dir.join(base_name)
    }
}

#[cfg(desktop)]
fn terminate_server_process(mut child: Child) {
    #[cfg(target_os = "windows")]
    {
        let pid = child.id().to_string();
        let _ = Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(desktop)]
#[tauri::command]
fn stop_server_for_update(state: tauri::State<'_, ServerChild>) {
    if let Ok(mut guard) = state.0.lock() {
        if let Some(child) = guard.take() {
            terminate_server_process(child);
        }
    }
}

#[tauri::command]
async fn fetch_m3u_playlist(url: String) -> Result<String, String> {
    let cleaned = url.trim();
    if !cleaned.starts_with("http://") && !cleaned.starts_with("https://") {
        return Err("URL IPTV inválida (deve começar com http:// ou https://).".to_string());
    }

    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .redirect(reqwest::redirect::Policy::limited(10))
        .timeout(std::time::Duration::from_secs(45))
        .user_agent("IPTVSmartersPro")
        .build()
        .map_err(|e| format!("Falha ao inicializar cliente HTTP nativo: {e}"))?;

    let response = client
        .get(cleaned)
        .header(reqwest::header::ACCEPT, "*/*")
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                format!("Tempo esgotado (45s) ao aguardar resposta do servidor IPTV: {e}")
            } else if e.is_connect() {
                format!("Não foi possível conectar ao servidor IPTV (DNS, porta bloqueada ou SSL): {e}")
            } else if e.is_redirect() {
                format!("Erro de redirecionamento HTTP no servidor IPTV: {e}")
            } else {
                format!("Falha de rede ao baixar lista IPTV: {e}")
            }
        })?;

    let status = response.status();
    if !status.is_success() {
        let reason = status.canonical_reason().unwrap_or("Erro HTTP");
        return Err(format!(
            "Servidor IPTV respondeu HTTP {} ({reason}). Verifique usuário, senha ou expiração da lista.",
            status.as_u16()
        ));
    }

    response
        .text()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                format!("Tempo esgotado durante o download do corpo da lista IPTV: {e}")
            } else {
                format!("Falha ao ler conteúdo retornado pelo servidor IPTV: {e}")
            }
        })
}

#[cfg(desktop)]
fn is_allowed_desktop_navigation(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" | "about" | "data" | "blob" => return true,
        "http" | "https" => {}
        _ => return false,
    }
    match url.host_str().map(|h| h.to_ascii_lowercase()).as_deref() {
        Some("localhost") | Some("127.0.0.1") | Some("tauri.localhost") => true,
        Some(host) if host.ends_with(".localhost") => true,
        _ => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .manage(torrent_stream::TorrentStreamManager::new());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(ServerChild(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            stop_server_for_update,
            fetch_m3u_playlist,
            torrent_stream::start_torrent_stream,
            torrent_stream::stop_torrent_stream,
        ]);

    #[cfg(not(desktop))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        fetch_m3u_playlist,
        torrent_stream::start_torrent_stream,
        torrent_stream::stop_torrent_stream,
    ]);

    builder
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // Cria a janela principal programaticamente para interceptar pop-ups e redirecionamentos de anúncios no Desktop
            #[cfg(desktop)]
            if app.get_webview_window("main").is_none() {
                if let Some(win_cfg) = app.config().app.windows.first() {
                    tauri::WebviewWindowBuilder::from_config(app.handle(), win_cfg)?
                        .on_new_window(|url, _features| {
                            log::warn!("[PlayHub] Pop-up bloqueado no WebView: {}", url);
                            NewWindowResponse::Deny
                        })
                        .on_navigation(|url| {
                            let allowed = is_allowed_desktop_navigation(url);
                            if !allowed {
                                log::warn!(
                                    "[PlayHub] Navegação externa bloqueada na janela principal: {}",
                                    url
                                );
                            }
                            allowed
                        })
                        .build()?;
                }
            }

            #[cfg(mobile)]
            if app.get_webview_window("main").is_none() {
                if let Some(win_cfg) = app.config().app.windows.first() {
                    tauri::WebviewWindowBuilder::from_config(app.handle(), win_cfg)?.build()?;
                }
            }

            #[cfg(desktop)]
            {
                let data_dir = app.path().app_data_dir()?;
                std::fs::create_dir_all(&data_dir)?;
                let log_path = data_dir.join("server.log");

                let exe_dir = std::env::current_exe()?
                    .parent()
                    .map(|p| p.to_path_buf())
                    .ok_or_else(|| {
                        std::io::Error::new(
                            std::io::ErrorKind::NotFound,
                            "Não foi possível resolver o diretório do executável.",
                        )
                    })?;

                // Só inicia o sidecar se a porta 127.0.0.1:3001 ainda não estiver ocupada (ex: dev externo)
                if TcpStream::connect("127.0.0.1:3001").is_err() {
                    if let Some(server_bin) = resolve_server_binary(&exe_dir) {
                        let ffmpeg_path = resolve_companion_binary(&exe_dir, "ffmpeg");
                        let ffprobe_path = resolve_companion_binary(&exe_dir, "ffprobe");

                        let mut cmd = Command::new(&server_bin);
                        cmd.current_dir(&exe_dir)
                            .env("PLAYHUB_DATA_DIR", data_dir.to_string_lossy().as_ref())
                            .env("FFMPEG_PATH", ffmpeg_path.to_string_lossy().as_ref())
                            .env("FFPROBE_PATH", ffprobe_path.to_string_lossy().as_ref())
                            .env("HOST", "0.0.0.0")
                            .env("PORT", "3001");

                        #[cfg(target_os = "windows")]
                        {
                            cmd.creation_flags(CREATE_NO_WINDOW);
                        }

                        if let Ok(mut log_file) = OpenOptions::new()
                            .create(true)
                            .append(true)
                            .open(&log_path)
                        {
                            let _ = writeln!(
                                log_file,
                                "\n--- [PlayHub] Iniciando backend: {} ---",
                                server_bin.display()
                            );
                            if let Ok(err_file) = log_file.try_clone() {
                                cmd.stdout(Stdio::from(log_file));
                                cmd.stderr(Stdio::from(err_file));
                            }
                        }

                        match cmd.spawn() {
                            Ok(child) => {
                                if let Ok(mut guard) = app.state::<ServerChild>().0.lock() {
                                    *guard = Some(child);
                                }
                            }
                            Err(err) => {
                                log::error!(
                                    "Falha ao iniciar backend {} : {}",
                                    server_bin.display(),
                                    err
                                );
                            }
                        }
                    } else {
                        if let Ok(mut log_file) = OpenOptions::new()
                            .create(true)
                            .append(true)
                            .open(&log_path)
                        {
                            let _ = writeln!(
                                log_file,
                                "\n--- [PlayHub] ERRO: playhub-server não encontrado em {} ---",
                                exe_dir.display()
                            );
                        }
                        log::error!(
                            "Binário playhub-server não encontrado em {}",
                            exe_dir.display()
                        );
                    }
                }
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                tauri::async_runtime::block_on(torrent_stream::cleanup_on_exit(app_handle));

                #[cfg(desktop)]
                if let Ok(mut guard) = app_handle.state::<ServerChild>().0.lock() {
                    if let Some(child) = guard.take() {
                        terminate_server_process(child);
                    }
                }
            }
        });
}
