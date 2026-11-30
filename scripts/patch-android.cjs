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

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.WebView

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
        webView.addJavascriptInterface(PlayHubVideoBridge(this), "PlayHubAndroid")
    }
}
`;

  fs.writeFileSync(mainKtPath, updated, 'utf8');
  console.log('MainActivity.kt atualizado com PlayHubVideoBridge em:', mainKtPath);
}

patchAndroidManifest();
patchMainActivity();
