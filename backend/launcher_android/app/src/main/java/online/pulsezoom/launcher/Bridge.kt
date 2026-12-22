package online.pulsezoom.launcher

import android.app.ActivityManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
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
    private val action = "${ctx.packageName}.INSTALL_STATUS"
    @Volatile private var busy = false

    // Resultado do instalador do Android (Android 5 a 14): avisa a tela da TV.
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            val pkg = i.getStringExtra("pkg") ?: ""
            when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    @Suppress("DEPRECATION")
                    val confirm = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                    confirm?.let { ctx.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                }
                PackageInstaller.STATUS_SUCCESS -> { busy = false; done(pkg, true, "Instalado") }
                else -> { busy = false; done(pkg, false, i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Instalação cancelada") }
            }
        }
    }

    init { ContextCompat.registerReceiver(ctx, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED) }

    fun release() { try { ctx.unregisterReceiver(receiver) } catch (_: Exception) {} }

    // ID de 10 caracteres (sem a letra O): gerado uma vez e guardado, igual depois de desligar/religar; só muda se limpar os dados ou formatar.
    @JavascriptInterface
    fun getDeviceId(): String {
        val prefs = ctx.getSharedPreferences("pulsezoom", Context.MODE_PRIVATE)
        prefs.getString("device_id", null)?.let { return it }
        val raw = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ANDROID_ID) ?: java.util.UUID.randomUUID().toString()
        val hex = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray()).joinToString("") { "%02X".format(it) }
        val id = hex.take(10).replace('O', '0')
        prefs.edit().putString("device_id", id).apply()
        return id
    }

    @JavascriptInterface
    fun setKeyMap(json: String) { ctx.getSharedPreferences("pulsezoom", Context.MODE_PRIVATE).edit().putString("keymap", json).apply() }

    @JavascriptInterface
    fun retry() { ctx.runOnUiThread { web.loadUrl(ctx.panelUrl()) } }

    @JavascriptInterface
    fun getInfo(): String = JSONObject().put("launcher_version", BuildConfig.VERSION_NAME).put("launcher_code", BuildConfig.VERSION_CODE)
        .put("android", Build.VERSION.RELEASE).put("sdk", Build.VERSION.SDK_INT).put("model", "${Build.MANUFACTURER} ${Build.MODEL}")
        .put("can_install", Build.VERSION.SDK_INT < 26 || pm.canRequestPackageInstalls()).toString()

    private fun info(pkg: String): PackageInfo? = try { pm.getPackageInfo(pkg, 0) } catch (e: Exception) { null }

    @Suppress("DEPRECATION")
    private fun codeOf(p: PackageInfo): Long = if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else p.versionCode.toLong()

    @JavascriptInterface
    fun isInstalled(pkg: String): Boolean = info(pkg) != null

    // Precisa atualizar quando o painel tem versão mais nova (pelo código da versão; sem código, pelo nome).
    @JavascriptInterface
    fun needsUpdate(pkg: String, version: String, code: Int): Boolean {
        val p = info(pkg) ?: return true
        if (code > 0) return codeOf(p) < code
        return version.isNotBlank() && p.versionName != version
    }

    @JavascriptInterface
    fun needsUpdate(pkg: String, version: String): Boolean = needsUpdate(pkg, version, 0)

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
            val i = info(p) ?: continue
            out.put(JSONObject().put("package", p).put("name", i.applicationInfo?.loadLabel(pm)?.toString() ?: p)
                .put("version", i.versionName ?: "").put("code", codeOf(i)))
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

    // O que falta para a launcher abrir ao ligar e o botão Home voltar para ela.
    @JavascriptInterface
    fun homeStatus(): String {
        val home = pm.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY)
        val isHome = home?.activityInfo?.packageName == ctx.packageName
        val overlay = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(ctx)
        val enabled = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
        val access = enabled.split(':').any { it.startsWith("${ctx.packageName}/") }
        return JSONObject().put("default_home", isHome).put("boot", overlay || access).put("home_button", isHome || access).put("sdk", Build.VERSION.SDK_INT).toString()
    }

    @JavascriptInterface
    fun askDefaultHome() {
        ctx.runOnUiThread {
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    val rm = ctx.getSystemService(android.app.role.RoleManager::class.java)
                    if (rm != null && rm.isRoleAvailable(android.app.role.RoleManager.ROLE_HOME) && !rm.isRoleHeld(android.app.role.RoleManager.ROLE_HOME)) {
                        ctx.startActivityForResult(rm.createRequestRoleIntent(android.app.role.RoleManager.ROLE_HOME), 7); return@runOnUiThread
                    }
                }
                ctx.startActivity(Intent(Settings.ACTION_HOME_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (e: Exception) {
                toast("Esta TV não deixa trocar a tela inicial: use a opção do botão Home.")
            }
        }
    }

    @JavascriptInterface
    fun askOverlay() {
        if (Build.VERSION.SDK_INT >= 23) ctx.runOnUiThread {
            try { ctx.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            catch (e: Exception) { open(Settings.ACTION_SETTINGS) }
        }
    }

    @JavascriptInterface
    fun askAccessibility() {
        ctx.runOnUiThread {
            try { ctx.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { open(Settings.ACTION_SETTINGS) }
        }
    }

    @JavascriptInterface
    fun openInstallPermission() {
        if (Build.VERSION.SDK_INT >= 26) ctx.runOnUiThread {
            ctx.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun open(action: String) { ctx.runOnUiThread { ctx.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }

    // Baixa o APK com progresso e instala pelo instalador do Android; se pedido, desinstala a versão antiga antes.
    @JavascriptInterface
    fun installApk(url: String, pkg: String, uninstallOld: Boolean) {
        if (busy) { toast("Aguarde: outra instalação está em andamento."); return }
        if (uninstallOld && pkg.isNotBlank() && isInstalled(pkg)) {
            toast("Desinstale a versão antiga e toque no app de novo para instalar a nova.")
            uninstall(pkg)
            done(pkg, false, "Desinstale a versão antiga")
            return
        }
        if (Build.VERSION.SDK_INT >= 26 && !pm.canRequestPackageInstalls()) {
            toast("Permita instalar apps para a Pulse Zoom Launcher e tente de novo.")
            openInstallPermission()
            done(pkg, false, "Permissão de instalação necessária")
            return
        }
        busy = true
        thread {
            try {
                val dir = File(ctx.cacheDir, "apks").apply { mkdirs() }
                val file = File(dir, "app.apk")
                val c = URL(url).openConnection() as HttpURLConnection
                c.instanceFollowRedirects = true
                c.connectTimeout = 20000
                c.readTimeout = 60000
                val total = c.contentLengthLong
                c.inputStream.use { input -> file.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024); var got = 0L; var last = -1
                    while (true) {
                        val n = input.read(buf); if (n < 0) break
                        out.write(buf, 0, n); got += n
                        val pct = if (total > 0) (got * 100 / total).toInt() else -1
                        if (pct != last && pct % 10 == 0) { last = pct; toast("Baixando… $pct%") }
                    }
                } }
                toast("Instalando…")
                val installer = pm.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                if (pkg.isNotBlank()) params.setAppPackageName(pkg)
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                val id = installer.createSession(params)
                installer.openSession(id).use { s ->
                    file.inputStream().use { input -> s.openWrite("app.apk", 0, file.length()).use { out -> input.copyTo(out); s.fsync(out) } }
                    val flags = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_UPDATE_CURRENT
                    val pi = PendingIntent.getBroadcast(ctx, id, Intent(action).setPackage(ctx.packageName).putExtra("pkg", pkg), flags)
                    s.commit(pi.intentSender)
                }
            } catch (e: Exception) {
                busy = false
                toast("Não foi possível instalar: ${e.message}")
                done(pkg, false, e.message ?: "erro")
            }
        }
    }

    // Atualiza a própria launcher quando o painel publica um APK com código de versão maior.
    fun checkSelfUpdate() {
        thread {
            try {
                val txt = URL("${BuildConfig.PANEL_URL}/api/launcher/${BuildConfig.COMPANY}/launcher-update").readText()
                val j = JSONObject(txt)
                val url = j.optString("url")
                if (url.isNotBlank() && url != "null" && j.optInt("version_code") > BuildConfig.VERSION_CODE) {
                    toast("Atualizando a launcher para a versão ${j.optString("version")}…")
                    installApk(url, ctx.packageName, false)
                }
            } catch (_: Exception) {}
        }
    }

    private fun done(pkg: String, ok: Boolean, msg: String) {
        val js = "window.__pzInstallDone && window.__pzInstallDone(${JSONObject.quote(pkg)}, $ok, ${JSONObject.quote(msg)})"
        ctx.runOnUiThread { web.evaluateJavascript(js, null) }
    }

    private fun toast(msg: String) {
        val js = JSONObject.quote(msg)
        ctx.runOnUiThread { web.evaluateJavascript("window.__pzToast && window.__pzToast($js)", null) }
    }
}
