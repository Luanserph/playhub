const fs = require('fs');
const path = require('path');

const MANIFEST_PATH = path.join(
  'src-tauri',
  'gen',
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml',
);
const JAVA_ROOT = path.join('src-tauri', 'gen', 'android', 'app', 'src', 'main', 'java');

function patchAndroidManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`AndroidManifest.xml não encontrado em ${MANIFEST_PATH}`);
  }

  let xml = fs.readFileSync(MANIFEST_PATH, 'utf8');

  // 1. Habilitar HTTP local (127.0.0.1 / LAN) com usesCleartextTraffic="true"
  if (/android:usesCleartextTraffic\s*=\s*"[^"]*"/.test(xml)) {
    xml = xml.replace(
      /android:usesCleartextTraffic\s*=\s*"[^"]*"/g,
      'android:usesCleartextTraffic="true"',
    );
  } else {
    xml = xml.replace(/<application\b/, '<application\n        android:usesCleartextTraffic="true"');
  }

  // 2. Evitar reinício da Activity ao girar a tela
  const cfgVal =
    'orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode';
  xml = xml.replace(/<activity\b([\s\S]*?)>/, (match, attrs) => {
    if (/android:configChanges\s*=\s*"[^"]*"/.test(attrs)) {
      return (
        '<activity' +
        attrs.replace(
          /android:configChanges\s*=\s*"[^"]*"/,
          `android:configChanges="${cfgVal}"`,
        ) +
        '>'
      );
    }
    return `<activity\n            android:configChanges="${cfgVal}"` + attrs + '>';
  });

  // 3. Visibilidade de pacotes no Android 11+ para players video/* e VLC
  if (!xml.includes('android:mimeType="video/*"')) {
    const queriesBlock = [
      '',
      '    <queries>',
      '        <intent>',
      '            <action android:name="android.intent.action.VIEW" />',
      '            <data android:mimeType="video/*" />',
      '        </intent>',
      '        <package android:name="org.videolan.vlc" />',
      '    </queries>',
      '',
    ].join('\n');
    xml = xml.replace(/<application\b/, `${queriesBlock}    <application`);
  }

  fs.writeFileSync(MANIFEST_PATH, xml, 'utf8');
  console.log('=== AndroidManifest.xml atualizado ===');
  console.log(xml);
}

function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === 'MainActivity.kt') {
      return full;
    }
  }
  return null;
}

function patchMainActivity() {
  const mainKtPath = findMainActivity(JAVA_ROOT);
  if (!mainKtPath) {
    throw new Error(`MainActivity.kt não encontrado em ${JAVA_ROOT}`);
  }

  const original = fs.readFileSync(mainKtPath, 'utf8');
  const pkgMatch = original.match(/^package\s+([^\s]+)/m);
  const pkgLine = pkgMatch ? `package ${pkgMatch[1]}` : 'package com.luanserph.playhub';

  const updated = `${pkgLine}

import android.annotation.TargetApi
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream

private val PLAYHUB_AD_DOMAINS = setOf(
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "popads.net",
    "popcash.net",
    "propellerads.com",
    "exoclick.com",
    "adsterra.com",
    "juicyads.com",
    "trafficjunky.com",
    "clickadu.com",
    "hilltopads.net",
    "monetag.com",
    "acscdn.com",
    "dtscout.com",
    "histats.com",
    "mc.yandex.ru",
    "onetag-sys.com",
    "adnxs.com",
    "taboola.com",
    "outbrain.com",
    "mgid.com"
)

private fun isPlayHubAdHost(rawHost: String?): Boolean {
    val host = rawHost?.lowercase()?.trim() ?: return false
    if (host.isEmpty()) return false
    return PLAYHUB_AD_DOMAINS.any { domain ->
        host == domain || host.endsWith(".$domain")
    }
}

private fun isPrivateLanOrLoopbackHost(host: String): Boolean {
    if (host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "tauri.localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
        return true
    }
    if (host.startsWith("192.168.") || host.startsWith("10.")) {
        return true
    }
    if (host.startsWith("172.")) {
        val secondOctet = host.split(".").getOrNull(1)?.toIntOrNull()
        if (secondOctet != null && secondOctet in 16..31) {
            return true
        }
    }
    return false
}

private fun isAllowedMainFrameNavigation(uri: Uri?): Boolean {
    if (uri == null) return false
    val scheme = uri.scheme?.lowercase() ?: ""
    if (scheme == "tauri" || scheme == "about" || scheme == "data" || scheme == "blob") {
        return true
    }
    if (scheme != "http" && scheme != "https") {
        return false
    }
    val host = uri.host?.lowercase() ?: return false
    if (isPrivateLanOrLoopbackHost(host)) {
        return true
    }
    if (host == "imdb.su" || host.endsWith(".imdb.su")) {
        return true
    }
    if (host == "youtube.com" || host.endsWith(".youtube.com") || host == "youtu.be" || host == "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com")) {
        return true
    }
    return false
}

class PlayHubAdBlockWebViewClient(private val delegate: WebViewClient?) : WebViewClient() {
    override fun shouldInterceptRequest(
        view: WebView?,
        request: WebResourceRequest?
    ): WebResourceResponse? {
        val host = request?.url?.host
        if (isPlayHubAdHost(host)) {
            return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
        }
        return delegate?.shouldInterceptRequest(view, request)
            ?: super.shouldInterceptRequest(view, request)
    }

    override fun shouldOverrideUrlLoading(
        view: WebView?,
        request: WebResourceRequest?
    ): Boolean {
        val uri = request?.url
        if (isPlayHubAdHost(uri?.host)) {
            return true
        }
        if (request?.isForMainFrame == true && !isAllowedMainFrameNavigation(uri)) {
            return true
        }
        return delegate?.shouldOverrideUrlLoading(view, request) ?: false
    }

    override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
        if (delegate != null) {
            delegate.onPageStarted(view, url, favicon)
        } else {
            super.onPageStarted(view, url, favicon)
        }
    }

    override fun onPageFinished(view: WebView?, url: String?) {
        if (delegate != null) {
            delegate.onPageFinished(view, url)
        } else {
            super.onPageFinished(view, url)
        }
    }

    override fun onLoadResource(view: WebView?, url: String?) {
        if (delegate != null) {
            delegate.onLoadResource(view, url)
        } else {
            super.onLoadResource(view, url)
        }
    }

    override fun onReceivedError(
        view: WebView?,
        request: WebResourceRequest?,
        error: WebResourceError?
    ) {
        if (delegate != null) {
            delegate.onReceivedError(view, request, error)
        } else {
            super.onReceivedError(view, request, error)
        }
    }

    override fun onReceivedHttpError(
        view: WebView?,
        request: WebResourceRequest?,
        errorResponse: WebResourceResponse?
    ) {
        if (delegate != null) {
            delegate.onReceivedHttpError(view, request, errorResponse)
        } else {
            super.onReceivedHttpError(view, request, errorResponse)
        }
    }

    override fun onReceivedSslError(
        view: WebView?,
        handler: SslErrorHandler?,
        error: SslError?
    ) {
        if (delegate != null) {
            delegate.onReceivedSslError(view, handler, error)
        } else {
            super.onReceivedSslError(view, handler, error)
        }
    }

    override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
        if (delegate != null) {
            delegate.doUpdateVisitedHistory(view, url, isReload)
        } else {
            super.doUpdateVisitedHistory(view, url, isReload)
        }
    }

    @TargetApi(Build.VERSION_CODES.O)
    override fun onRenderProcessGone(
        view: WebView?,
        detail: RenderProcessGoneDetail?
    ): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            delegate?.onRenderProcessGone(view, detail)
                ?: super.onRenderProcessGone(view, detail)
        } else {
            false
        }
    }
}

class PlayHubVideoBridge(private val activity: Activity) {
    @JavascriptInterface
    fun openVideoUrl(url: String, title: String?): Boolean {
        return try {
            val cleaned = url.trim()
            if (cleaned.isEmpty()) return false
            val uri = Uri.parse(cleaned)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "video/*")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (!title.isNullOrBlank()) {
                    putExtra("title", title)
                }
            }
            val pm = activity.packageManager
            val handlers = pm.queryIntentActivities(intent, 0)
            if (handlers.isEmpty()) {
                false
            } else {
                val hasVlc = handlers.any { it.activityInfo.packageName == "org.videolan.vlc" }
                if (hasVlc && handlers.size == 1) {
                    intent.setPackage("org.videolan.vlc")
                    activity.startActivity(intent)
                } else {
                    val chooser = Intent.createChooser(intent, "Abrir vídeo com")
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.startActivity(chooser)
                }
                true
            }
        } catch (_: Exception) {
            false
        }
    }
}

class MainActivity : TauriActivity() {
    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        webView.settings.javaScriptCanOpenWindowsAutomatically = false
        webView.settings.setSupportMultipleWindows(false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val existingClient = webView.webViewClient
            webView.webViewClient = PlayHubAdBlockWebViewClient(existingClient)
        }
        webView.addJavascriptInterface(PlayHubVideoBridge(this), "PlayHubAndroid")
    }
}
`;

  fs.writeFileSync(mainKtPath, updated, 'utf8');
  console.log('MainActivity.kt atualizado com PlayHubVideoBridge + PlayHubAdBlockWebViewClient em:', mainKtPath);
}

patchAndroidManifest();
patchMainActivity();
