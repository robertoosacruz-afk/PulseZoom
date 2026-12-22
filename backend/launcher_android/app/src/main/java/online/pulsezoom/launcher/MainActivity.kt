package online.pulsezoom.launcher

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

// Tela inicial da TV Box: abre a tela da TV do painel (/tv/{empresa}) e expõe a ponte "PulseBox" para instalar e abrir apps.
class MainActivity : Activity() {
    private lateinit var web: WebView
    lateinit var bridge: Bridge

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        bridge = Bridge(this, web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        web.webViewClient = object : WebViewClient() {
            // Sem internet ou painel fora do ar: mostra a tela azul com o código guardada dentro do app.
            override fun onReceivedError(v: WebView, req: android.webkit.WebResourceRequest, err: android.webkit.WebResourceError) {
                if (req.isForMainFrame) v.loadUrl("file:///android_asset/offline.html#${bridge.getDeviceId()}")
            }
            override fun onReceivedHttpError(v: WebView, req: android.webkit.WebResourceRequest, res: android.webkit.WebResourceResponse) {
                if (req.isForMainFrame && res.statusCode >= 500) v.loadUrl("file:///android_asset/offline.html#${bridge.getDeviceId()}")
            }
        }
        web.webChromeClient = WebChromeClient()
        web.addJavascriptInterface(bridge, "PulseBox")
        web.isFocusable = true
        web.isFocusableInTouchMode = true
        setContentView(web)
        hideBars()
        web.loadUrl(panelUrl())
        bridge.checkSelfUpdate()
    }

    private var lastCheck = System.currentTimeMillis()

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra("guard")?.let { g -> web.evaluateJavascript("window.__pzGuard && window.__pzGuard('$g')", null) }
    }

    override fun onResume() {
        super.onResume()
        hideBars()
        web.evaluateJavascript("window.dispatchEvent(new Event('focus'))", null)
        // procura versão nova da launcher a cada 6 horas (e sempre que a TV volta para a tela inicial depois disso)
        if (System.currentTimeMillis() - lastCheck > 6 * 3600 * 1000L) { lastCheck = System.currentTimeMillis(); bridge.checkSelfUpdate() }
    }

    override fun onDestroy() {
        bridge.release()
        super.onDestroy()
    }

    private fun hideBars() {
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
    }

    // Voltar fecha janelas da tela; como é a tela inicial, nunca sai do app.
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            web.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))", null)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    @Deprecated("Deprecated in Java")
    fun panelUrl() = "${BuildConfig.PANEL_URL}/tv/${BuildConfig.COMPANY}?code=${bridge.getDeviceId()}"

    override fun onBackPressed() { /* tela inicial: não fecha */ }
}
