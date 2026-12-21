package online.pulsezoom.launcher

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

// Funções que a tela da TV chama por window.PulseBox.*
class Bridge(private val ctx: MainActivity, private val web: WebView) {
    private val pm: PackageManager = ctx.packageManager

    @JavascriptInterface
    fun getDeviceId(): String {
        // ID estável de 10 caracteres (sem a letra O, para não confundir com zero)
        val raw = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ANDROID_ID) ?: "pulsebox"
        val hex = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray()).joinToString("") { "%02X".format(it) }
        return hex.take(10).replace('O', '0')
    }

    @JavascriptInterface
    fun isInstalled(pkg: String): Boolean = try { pm.getPackageInfo(pkg, 0); true } catch (e: Exception) { false }

    @JavascriptInterface
    fun needsUpdate(pkg: String, version: String): Boolean = try {
        version.isNotBlank() && pm.getPackageInfo(pkg, 0).versionName != version
    } catch (e: Exception) { true }

    @JavascriptInterface
    fun openApp(pkg: String) {
        val i = pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg)
        if (i != null) ctx.runOnUiThread { ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } else toast("App não instalado: $pkg")
    }

    @JavascriptInterface
    fun listApps(): String {
        val out = JSONArray()
        val launchable = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val tv = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
        val pkgs = (pm.queryIntentActivities(launchable, 0) + pm.queryIntentActivities(tv, 0)).map { it.activityInfo.packageName }.toSortedSet()
        for (p in pkgs) {
            if (p == ctx.packageName) continue
            try {
                val info = pm.getPackageInfo(p, 0)
                out.put(JSONObject().put("package", p).put("name", info.applicationInfo.loadLabel(pm).toString()).put("version", info.versionName ?: ""))
            } catch (_: Exception) {}
        }
        return out.toString()
    }

    @JavascriptInterface
    fun uninstall(pkg: String) {
        ctx.runOnUiThread { ctx.startActivity(Intent(Intent.ACTION_DELETE, Uri.parse("package:$pkg")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    // Android não deixa um app comum forçar a parada de outro: abre a tela do app, onde fica o botão "Forçar parada".
    @JavascriptInterface
    fun forceStop(pkg: String) {
        ctx.runOnUiThread { ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    @JavascriptInterface
    fun clearMemory() {
        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        pm.getInstalledApplications(0).forEach { if (it.packageName != ctx.packageName) am.killBackgroundProcesses(it.packageName) }
        System.gc()
    }

    @JavascriptInterface
    fun clearCache() { ctx.runOnUiThread { web.clearCache(true) } }

    @JavascriptInterface
    fun openWifi() = open(Settings.ACTION_WIFI_SETTINGS)

    @JavascriptInterface
    fun openSettings() = open(Settings.ACTION_SETTINGS)

    @JavascriptInterface
    fun openDateSettings() = open(Settings.ACTION_DATE_SETTINGS)

    private fun open(action: String) { ctx.runOnUiThread { ctx.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }

    // Baixa o APK mostrando o progresso na tela e abre o instalador; se pedido, desinstala a versão antiga antes.
    @JavascriptInterface
    fun installApk(url: String, pkg: String, uninstallOld: Boolean) {
        if (uninstallOld && pkg.isNotBlank() && isInstalled(pkg)) {
            toast("Desinstale a versão antiga e toque no app de novo para instalar a nova.")
            uninstall(pkg)
            return
        }
        if (Build.VERSION.SDK_INT >= 26 && !pm.canRequestPackageInstalls()) {
            toast("Permita instalar apps para a Pulse Zoom Launcher e tente de novo.")
            open(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
            return
        }
        thread {
            try {
                val dir = File(ctx.cacheDir, "apks").apply { mkdirs() }
                val file = File(dir, "app.apk")
                val c = URL(url).openConnection() as HttpURLConnection
                c.instanceFollowRedirects = true
                val total = c.contentLength.toLong()
                c.inputStream.use { input -> file.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024); var done = 0L; var last = -1
                    while (true) {
                        val n = input.read(buf); if (n < 0) break
                        out.write(buf, 0, n); done += n
                        val pct = if (total > 0) (done * 100 / total).toInt() else -1
                        if (pct != last && pct % 5 == 0) { last = pct; toast("Baixando… $pct%") }
                    }
                } }
                val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", file)
                ctx.runOnUiThread {
                    ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
                }
            } catch (e: Exception) { toast("Não foi possível baixar o app: ${e.message}") }
        }
    }

    // Atualiza a própria launcher quando o painel publica uma versão nova (Launcher Box > Configurações > link do APK).
    fun checkSelfUpdate() {
        thread {
            try {
                val txt = URL("${BuildConfig.PANEL_URL}/api/launcher/${BuildConfig.COMPANY}/download").readText()
                val url = JSONObject(txt).getJSONObject("download").optString("url")
                val ver = Regex("v(\\d+\\.\\d+\\.\\d+)").find(url)?.groupValues?.get(1)
                if (url.isNotBlank() && ver != null && ver != BuildConfig.VERSION_NAME) installApk(url, ctx.packageName, false)
            } catch (_: Exception) {}
        }
    }

    private fun toast(msg: String) {
        val js = JSONObject.quote(msg)
        ctx.runOnUiThread { web.evaluateJavascript("window.__pzToast && window.__pzToast($js)", null) }
    }
}
