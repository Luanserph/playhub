<div align="center">

<img src="public/icons/icon-192.png" alt="PlayHub" width="96" />

# PlayHub

**Cinema em casa editorial, Hubs temáticos por plataforma e reprodução inteligente no Windows, Android, Android TV / Fire TV Stick e Web / PWA (iPhone & iPad).**

[![Versão](https://img.shields.io/github/v/release/Luanserph/playhub?style=flat-square&label=vers%C3%A3o&color=18181b&labelColor=09090b)](https://github.com/Luanserph/playhub/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-18181b?style=flat-square&logo=windows&logoColor=fafafa&labelColor=09090b)](https://github.com/Luanserph/playhub/releases/latest)
[![Android & TV](https://img.shields.io/badge/Android%20%26%20Fire%20TV-APK%20arm64-18181b?style=flat-square&logo=android&logoColor=3ddc84&labelColor=09090b)](https://github.com/Luanserph/playhub/releases/latest)
[![Web PWA](https://img.shields.io/badge/Web%20%2F%20iOS-PWA%20GitHub%20Pages-18181b?style=flat-square&logo=apple&logoColor=fafafa&labelColor=09090b)](https://luanserph.github.io/playhub/)
[![Stack](https://img.shields.io/badge/Tauri%20v2-React%20%2B%20Rust%20%2B%20Node%20SEA-18181b?style=flat-square&logo=tauri&logoColor=fafafa&labelColor=09090b)](#arquitetura-técnica)

<br />

**[Abrir Web App / PWA (iPhone, iPad & Navegador)](https://luanserph.github.io/playhub/)** &nbsp;·&nbsp; **[Baixar Windows (`.exe`) e Android / TV (`.apk`)](https://github.com/Luanserph/playhub/releases/latest)** &nbsp;·&nbsp; [Galeria](#galeria-dos-hubs-temáticos) &nbsp;·&nbsp; [Instalação](#guia-de-instalação-por-plataforma) &nbsp;·&nbsp; [Arquitetura](#arquitetura-técnica)

</div>

---

> **Experiência de cinema limpa em qualquer tela:** o PlayHub une a estética editorial minimalista (inspirada em Apple TV+ e MUBI) com **Hubs temáticos reativos**, motor P2P local (Rust `librqbit` no Android e Node.js + FFmpeg no Windows), modo Embed híbrido com **AdGuard DNS nativo**, Quick Resume e navegação completa por controle remoto D-Pad na TV.

---

## Galeria dos Hubs Temáticos

<table width="100%">
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/hub-netflix.png" alt="Hub Netflix no PlayHub" width="100%" />
      <sub><strong>Hub Netflix</strong> — fundo dinâmico reativo com aurora vermelha e logo SVG animada</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/hub-max.png" alt="Hub Max (HBO) no PlayHub" width="100%" />
      <sub><strong>Hub Max (HBO)</strong> — paleta azul/violeta e trilhos deduplicados de séries e filmes</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/hub-disney.png" alt="Hub Disney+ no PlayHub" width="100%" />
      <sub><strong>Hub Disney+</strong> — brilho estrelado ciano com troca rápida entre plataformas</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/hub-animes.png" alt="Área Animes no PlayHub" width="100%" />
      <sub><strong>Área Animes</strong> — estética neon (アニメ), filtro por subgênero e partículas sakura</sub>
    </td>
  </tr>
</table>

---

## Plataformas Suportadas

| Plataforma | Formato | Recursos Principais |
| :--- | :--- | :--- |
| **Windows 10 / 11** | Instalador NSIS (`.exe`) | Sidecar Node.js SEA + FFmpeg/FFprobe embutidos, P2P local com remux/NVENC, Downloads Offline, AdGuard DoH no WebView2, bloqueio nativo de pop-ups (`on_new_window` / `on_navigation`) e Auto-Updater assinado. |
| **Android (Celular & Tablet)** | APK assinado (`arm64`) | Motor BitTorrent nativo em **Rust (`librqbit`)**, Intent nativo `video/*` (VLC / Nova / MX Player com Quick Resume exato), AdGuard DNS-over-HTTPS no WebView, tela cheia real (`WebChromeClient`), botão Voltar nativo e suporte opcional a Servidor LAN do PC. |
| **Android TV / Google TV / Fire TV Stick** | Mesmo APK (`arm64`) | `LEANBACK_LAUNCHER` + banner nativo na tela inicial da TV, navegação espacial completa via **controle remoto (D-Pad)** com anel de foco de alto contraste e saída controlada com 2 toques no Voltar. |
| **Web App / PWA (iPhone, iPad & Browsers)** | HTTPS ([GitHub Pages](https://luanserph.github.io/playhub/) / Vercel) | Instalável via **Adicionar à Tela de Início** (Safari iOS/iPadOS e Chrome/Edge), `playsInline`, modo Embed priorizado automaticamente, URL Schemes para **Outplayer**, **VLC for Mobile** e **Infuse**, Service Worker *network-first* e conexão opcional ao Servidor LAN do PC. |

---

## Hubs Temáticos & Experiência Visual

A tela inicial reúne uma faixa **Canais & Plataformas** em *frosted glass* com logos vetoriais SVG próprias que acendem na cor oficial da marca ao tocar ou passar o cursor:

- **Área Animes (`アニメ`):** curadoria TMDB (`genre=16` + `original_language=ja`), alternador *Todos · Séries · Filmes*, filtros rápidos (*Ação & Shonen*, *Fantasia*, *Seinen / Sombrios*, *Sci-Fi*, *Comédia*), textura *halftone* de mangá e partículas de sakura.
- **Área Kids (Até 12 anos):** curadoria segura por classificação indicativa BR (**Livre (L) · Até 10 · Até 12**), bloqueio de Terror/Suspense/Crime, busca interna filtrada e paleta acolhedora azul-celeste/turquesa/âmbar.
- **Hubs por Plataforma de Streaming:** **Netflix**, **Max (HBO)**, **Disney+**, **Prime Video**, **Apple TV+**, **Paramount+**, **Hulu** e **Shudder** — cada um com `DynamicHubBackdrop` de 4 camadas 100% GPU-accelerated (arte desfocada em crossfade sem flash preto, aurora Ambilight da marca, logo SVG desfocada animada e partículas suaves), trilhos deduplicados e grade infinita.

---

## Player Híbrido, Legendas & Proteção Anti-Anúncios

- **Player Nativo + Modo Embed (`imdb.su`):**
  - Overlay de buffer imersivo com a arte desfocada do título, peers, velocidade (`KB/s` / `MB/s`) e barra de progresso.
  - Toque único na tela alterna apenas a HUD (sem pausar acidentalmente), botão central dedicado de Play/Pause e **duplo toque nas laterais** (`-10s` / `+10s`).
  - Proporção customizável (*Ajustar*, *Preencher*, *Esticar*, `16:9`, `4:3`, `21:9`) e tela cheia real no Desktop e Android.
- **Quick Resume (Continuar Assistindo):**
  - Salva progresso automaticamente no Player Nativo, no **Modo Embed** (`postMessage` + rastreador de tempo ativo a cada 15s) e ao enviar para **Players Externos** (passando `position` em ms e `from_start=false` para o VLC/MX Player).
- **Legendas PT-BR em 3 camadas:** faixas embutidas em MKV/MP4 + OpenSubtitles + Wyzie Subs, com tradução automática por IA, upload local (`.srt`/`.vtt`/`.ass`), tamanho (`P`/`M`/`G`), ajuste de delay (`-0.5s`/`+0.5s`) e Dublagem Neural experimental.
- **Bloqueio de Anúncios em Camadas:**
  - **Windows:** AdGuard DNS-over-HTTPS no WebView2 (`additionalBrowserArgs`) + bloqueio nativo de pop-ups (`NewWindowResponse::Deny`) e redirecionamentos externos (`on_navigation`).
  - **Android:** bloqueio de pop-ups no WebView + filtro de ad-networks + verificação em tempo real via **AdGuard DNS-over-HTTPS** (`dns.adguard-dns.com`) com cache local.
- **Tutorial Guiado em 3 Etapas:** configura e valida **Chave TMDB**, **Add-ons Stremio** (com validação real do `manifest.json` e suporte a `stream`) e **AdGuard DNS** (Android, iPhone/iPad, Fire TV e Windows).

---

## Guia de Instalação por Plataforma

### Windows 10 / 11
1. Baixe o instalador `.exe` na aba **[Releases](https://github.com/Luanserph/playhub/releases/latest)**.
2. Execute o instalador (não exige permissões de administrador nem instalar Node/FFmpeg).
3. Siga o **Tutorial Guiado** na primeira abertura (Chave TMDB + Add-ons Stremio).

### Android, Android TV e Fire TV Stick
1. Baixe o arquivo **`PlayHub-android-arm64.apk`** na aba **[Releases](https://github.com/Luanserph/playhub/releases/latest)**.
2. No celular, instale o APK diretamente. Na **Android TV / Fire TV Stick**, envie o APK via *Downloader* ou *Send Files to TV* — o PlayHub aparecerá automaticamente na tela inicial da TV.
3. Recomendado instalar o **VLC for Android** para reproduzir arquivos `.mkv` / `HEVC` via Intent nativo.

### Web App / PWA (iPhone, iPad e Navegadores)
1. Acesse **[https://luanserph.github.io/playhub/](https://luanserph.github.io/playhub/)** (ou faça deploy próprio em 1 clique na **Vercel** usando o `vercel.json` incluso).
2. **No iPhone / iPad (Safari):** toque em **Compartilhar (`□↑`)** → **Adicionar à Tela de Início** para usar em tela cheia como aplicativo nativo.
3. **No Chrome / Edge:** clique no banner **Instalar Aplicativo** (ou abra *Configurações → Instalar como Aplicativo*).
4. *(Opcional)* Conecte o endereço do **Servidor LAN do PlayHub PC** nas Configurações para liberar streaming P2P de torrents no navegador ou enviar streams HTTP para **Outplayer**, **VLC for Mobile** ou **Infuse**.

---

## Atalhos de Teclado e Controle Remoto (D-Pad)

| Tecla / Controle | Ação |
| :---: | :--- |
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> + <kbd>Enter</kbd> | Navegação espacial por carrosséis, grades, Hubs e menus (TV / Teclado) |
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | Busca Spotlight por título ou ID do IMDb (`tt...`) |
| <kbd>Espaço</kbd> ou <kbd>K</kbd> | Pausar ou retomar no player |
| <kbd>←</kbd> / <kbd>→</kbd> *(no player)* | Voltar ou avançar 10 segundos |
| <kbd>A</kbd> | Alternar proporção de tela (*Aspect Ratio*) |
| <kbd>C</kbd> / <kbd>G</kbd> / <kbd>H</kbd> | Ligar/desligar legendas e ajustar delay (`-0.5s` / `+0.5s`) |
| <kbd>M</kbd> / <kbd>F</kbd> / <kbd>Esc</kbd> | Mudo, Tela Cheia e Voltar |

---

## Arquitetura Técnica

<details>
<summary><strong>Visão geral da stack e pipelines de CI/CD</strong></summary>

<br />

- **Frontend / PWA (`src/`, `public/`):** React 19, TypeScript, Vite 8, Tailwind CSS v4, Framer Motion, `hls.js`, `manifest.webmanifest` e Service Worker *network-first* (`public/sw.js`, ativo apenas fora do Tauri).
- **App Nativo (`src-tauri/`):** Tauri v2 (Rust) com:
  - **Windows Desktop:** gestão do sidecar `playhub-server` (Fastify compilado via **Node.js SEA** + `esbuild` + `postject`) junto de `ffmpeg` e `ffprobe`, AdGuard DoH no WebView2, `on_new_window`/`on_navigation` e Tauri Updater assinado.
  - **Android / Android TV:** motor BitTorrent sequencial em Rust (**`librqbit`** com `rust-tls` + servidor HTTP Range local `axum`) e patch automatizado via `scripts/patch-android.cjs` (`MainActivity.kt` com `PlayHubVideoBridge`, `PlayHubAdBlockWebViewClient` + AdGuard DoH, `PlayHubFullscreenChromeClient` e `OnBackPressedCallback`).
- **CI/CD no GitHub Actions (`.github/workflows/`):**
  - `release.yml`: build e assinatura do instalador Windows NSIS + manifesto do updater (`latest.json`).
  - `android.yml`: cross-compile Rust `aarch64-linux-android`, patch TV/Kotlin, assinatura APK (`zipalign` + `apksigner`) e anexo automático à Release.
  - `deploy-web.yml`: build estático com `VITE_BASE_PATH` dinâmico e publicação automática no **GitHub Pages** a cada `push` na `main`.

</details>

### Rodando localmente (Desenvolvimento)

Pré-requisitos: **Node.js 22+** (e `ffmpeg`/`ffprobe` no `PATH` para remux de MKV no backend).

```bash
# 1. Instale as dependências do frontend e do backend
npm install
npm --prefix server install

# 2. Inicie o servidor local (http://127.0.0.1:3001)
npm --prefix server run dev

# 3. Em outro terminal, inicie o frontend Vite (http://localhost:5173)
npm run dev
```

Para testar o build Web/PWA estático:

```bash
npm run build
npm run preview
```

---

<div align="center">
  <sub>PlayHub — Cinema em casa sem complicação, em qualquer tela.</sub>
</div>
