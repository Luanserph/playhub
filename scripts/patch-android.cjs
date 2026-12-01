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

  // 2. Banner para Android TV / Google TV / Fire TV Stick
  if (!/android:banner\s*=/.test(xml)) {
    xml = xml.replace(/<application\b/, '<application\n        android:banner="@mipmap/ic_launcher"');
  }

  // 3. Recursos Android TV / Fire TV (touchscreen e leanback opcionais)
  if (!xml.includes('android.hardware.touchscreen')) {
    xml = xml.replace(
      /<application\b/,
      '    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />\n    <application',
    );
  }
  if (!xml.includes('android.software.leanback')) {
    xml = xml.replace(
      /<application\b/,
      '    <uses-feature android:name="android.software.leanback" android:required="false" />\n    <application',
    );
  }

  // 4. Evitar reinício da Activity ao girar a tela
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

  // 5. Categoria LEANBACK_LAUNCHER no intent-filter principal para aparecer na tela inicial da TV
  if (!xml.includes('android.intent.category.LEANBACK_LAUNCHER')) {
    xml = xml.replace(
      /<category\s+android:name="android\.intent\.category\.LAUNCHER"\s*\/>/,
      '<category android:name="android.intent.category.LAUNCHER" />\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />',
    );
  }

  // 6. Visibilidade de pacotes no Android 11+ para players video/* e VLC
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
  console.log('=== AndroidManifest.xml atualizado (TV + Cleartext + Queries) ===');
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
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap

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

private val ADGUARD_BYPASS_DOMAINS = setOf(
    "imdb.su",
    "themoviedb.org",
    "tmdb.org",
    "youtube.com",
    "youtu.be",
    "youtube-nocookie.com",
    "googlevideo.com",
    "ytimg.com",
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "dns.adguard-dns.com"
)

private val adGuardDnsCache = ConcurrentHashMap<String, Boolean>()
private const val ADGUARD_CACHE_MAX_SIZE = 2000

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

private fun shouldSkipAdGuardLookup(host: String): Boolean {
    if (isPrivateLanOrLoopbackHost(host)) return true
    if (host.all { it.isDigit() || it == '.' }) return true
    return ADGUARD_BYPASS_DOMAINS.any { domain ->
        host == domain || host.endsWith(".$domain")
    }
}

private fun isBlockedByAdGuardDns(rawHost: String?): Boolean {
    val host = rawHost?.lowercase()?.trim() ?: return false
    if (host.isEmpty() || shouldSkipAdGuardLookup(host)) return false

    adGuardDnsCache[host]?.let { return it }

    var conn: HttpURLConnection? = null
    return try {
        val encoded = URLEncoder.encode(host, "UTF-8")
        val url = URL("https://dns.adguard-dns.com/resolve?name=$encoded&type=A")
        conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 1200
            readTimeout = 1200
            setRequestProperty("Accept", "application/dns-json")
        }
        if (conn.responseCode != HttpURLConnection.HTTP_OK) {
            return false
        }
        val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        val json = JSONObject(body)
        val status = json.optInt("Status", 0)
        val answers = json.optJSONArray("Answer")

        var blocked = status != 0 || answers == null || answers.length() == 0
        if (!blocked && answers != null) {
            var hasValidARecord = false
            for (i in 0 until answers.length()) {
                val rec = answers.optJSONObject(i) ?: continue
                val recType = rec.optInt("type", -1)
                val data = rec.optString("data", "").trim()
                if (data == "0.0.0.0" || data == "::") {
                    blocked = true
                    break
                }
                if (recType == 1 && data.isNotEmpty()) {
                    hasValidARecord = true
                }
            }
            if (!blocked && !hasValidARecord) {
                blocked = true
            }
        }

        if (adGuardDnsCache.size >= ADGUARD_CACHE_MAX_SIZE) {
            adGuardDnsCache.clear()
        }
        adGuardDnsCache[host] = blocked
        blocked
    } catch (_: Exception) {
        false
    } finally {
        conn?.disconnect()
    }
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
        if (isPlayHubAdHost(host) || isBlockedByAdGuardDns(host)) {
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

class PlayHubFullscreenChromeClient(private val activity: Activity) : WebChromeClient() {
    private var customView: View? = null
    private var customViewContainer: FrameLayout? = null
    private var customViewCallback: CustomViewCallback? = null

    fun isInFullscreen(): Boolean = customView != null

    fun exitFullscreen() {
        onHideCustomView()
    }

    override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
        if (view == null) return
        if (customView != null) {
            callback?.onCustomViewHidden()
            return
        }
        customView = view
        customViewCallback = callback

        val decor = activity.window.decorView as? FrameLayout ?: return
        val container = FrameLayout(activity).apply {
            setBackgroundColor(Color.BLACK)
            addView(
                view,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
        }
        customViewContainer = container
        decor.addView(
            container,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        hideSystemBars()
    }

    override fun onHideCustomView() {
        val decor = activity.window.decorView as? FrameLayout
        customViewContainer?.let { container ->
            container.removeAllViews()
            decor?.removeView(container)
        }
        customViewContainer = null
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        showSystemBars()
    }

    private fun hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            activity.window.insetsController?.let { controller ->
                controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                controller.systemBarsBehavior =
                    WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            activity.window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                )
        }
    }

    private fun showSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            activity.window.insetsController?.show(
                WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars()
            )
        } else {
            @Suppress("DEPRECATION")
            activity.window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
        }
    }
}

class PlayHubVideoBridge(
    private val activity: Activity,
    private val webViewProvider: () -> WebView?
) {
    @JavascriptInterface
    fun tapWebView(normX: Float, normY: Float) {
        val clampedX = normX.coerceIn(0f, 1f)
        val clampedY = normY.coerceIn(0f, 1f)
        activity.runOnUiThread {
            val wv = webViewProvider() ?: return@runOnUiThread
            if (wv.width <= 0 || wv.height <= 0) return@runOnUiThread
            val x = wv.width * clampedX
            val y = wv.height * clampedY
            val downTime = SystemClock.uptimeMillis()
            val downEvent = MotionEvent.obtain(
                downTime,
                downTime,
                MotionEvent.ACTION_DOWN,
                x,
                y,
                0
            )
            wv.dispatchTouchEvent(downEvent)
            downEvent.recycle()

            wv.postDelayed({
                val upTime = SystemClock.uptimeMillis()
                val upEvent = MotionEvent.obtain(
                    downTime,
                    upTime,
                    MotionEvent.ACTION_UP,
                    x,
                    y,
                    0
                )
                wv.dispatchTouchEvent(upEvent)
                upEvent.recycle()
            }, 40L)
        }
    }

    @JavascriptInterface
    fun openVideoUrl(url: String, title: String?): Boolean {
        return openVideoUrl(url, title, 0L)
    }

    @JavascriptInterface
    fun openVideoUrl(url: String, title: String?, startPositionMs: Long): Boolean {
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
                if (startPositionMs > 0L) {
                    putExtra("position", startPositionMs)
                    putExtra("from_start", false)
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
    private var activeWebView: WebView? = null
    private var fullscreenChromeClient: PlayHubFullscreenChromeClient? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val chrome = fullscreenChromeClient
                if (chrome != null && chrome.isInFullscreen()) {
                    chrome.exitFullscreen()
                    return
                }

                val wv = activeWebView
                if (wv == null) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                    return
                }

                wv.evaluateJavascript(
                    "(function(){try{return window.__playhubHandleBack?window.__playhubHandleBack():'exit';}catch(e){return 'exit';}})()"
                ) { raw ->
                    val cleaned = raw?.trim()?.trim('"')
                    if (cleaned != "handled") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            val keyName = when (event.keyCode) {
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "MediaPlayPause"
                KeyEvent.KEYCODE_MEDIA_PLAY -> "MediaPlay"
                KeyEvent.KEYCODE_MEDIA_PAUSE -> "MediaPause"
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "MediaFastForward"
                KeyEvent.KEYCODE_MEDIA_REWIND -> "MediaRewind"
                else -> null
            }
            if (keyName != null) {
                val wv = activeWebView
                if (wv != null) {
                    wv.evaluateJavascript(
                        "(function(){try{window.__playhubMediaKey&&window.__playhubMediaKey('$keyName');}catch(e){}})()",
                        null
                    )
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        activeWebView = webView
        webView.settings.javaScriptCanOpenWindowsAutomatically = false
        webView.settings.setSupportMultipleWindows(false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val existingClient = webView.webViewClient
            webView.webViewClient = PlayHubAdBlockWebViewClient(existingClient)
        }
        val chrome = PlayHubFullscreenChromeClient(this)
        fullscreenChromeClient = chrome
        webView.webChromeClient = chrome
        webView.addJavascriptInterface(PlayHubVideoBridge(this) { activeWebView }, "PlayHubAndroid")
    }
}
`;

  fs.writeFileSync(mainKtPath, updated, 'utf8');
  console.log('MainActivity.kt atualizado (VideoBridge + AdGuard DoH + Fullscreen + OnBackPressed) em:', mainKtPath);
}

patchAndroidManifest();
patchMainActivity();
