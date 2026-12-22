package online.pulsezoom.launcher

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.content.pm.PackageManager
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import org.json.JSONArray

// Botão Home: nas TVs que não deixam trocar a tela inicial (ex.: Google TV), quando a tela inicial original
// aparece, a Pulse Zoom volta para a frente. Só funciona depois de ligada em Configurações > Acessibilidade.
class HomeService : AccessibilityService() {
    private var homes: Set<String> = emptySet()
    private var last = 0L

    override fun onServiceConnected() { homes = otherHomes() }

    private fun otherHomes(): Set<String> {
        val i = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        return packageManager.queryIntentActivities(i, PackageManager.MATCH_ALL).map { it.activityInfo.packageName }.filter { it != packageName }.toSet()
    }

    override fun onAccessibilityEvent(e: AccessibilityEvent?) {
        if (e?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = e.packageName?.toString() ?: return
        if (pkg !in homes || System.currentTimeMillis() - last < 1500) return
        last = System.currentTimeMillis()
        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
    }

    // Botões do controle configurados no painel (Administração > Botões do controle): abrir um app ou pedir a senha (APPS/SETUP).
    override fun onKeyEvent(e: KeyEvent): Boolean {
        val name = KEYS[e.keyCode] ?: return false
        val map = try { JSONArray(getSharedPreferences("pulsezoom", MODE_PRIVATE).getString("keymap", "[]")) } catch (x: Exception) { JSONArray() }
        for (i in 0 until map.length()) {
            val k = map.getJSONObject(i)
            if (k.optString("key") != name) continue
            if (e.action == KeyEvent.ACTION_UP) {
                val pkg = k.optString("package")
                val launch = if (pkg.isNotBlank()) packageManager.getLeanbackLaunchIntentForPackage(pkg) ?: packageManager.getLaunchIntentForPackage(pkg) else null
                if (launch != null) startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                else startActivity(Intent(this, MainActivity::class.java).putExtra("guard", name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
            }
            return true  // consumido: o botão original não abre
        }
        return false
    }

    override fun onInterrupt() {}

    companion object {
        val KEYS = mapOf(KeyEvent.KEYCODE_PROG_RED to "VERMELHO", KeyEvent.KEYCODE_PROG_GREEN to "VERDE", KeyEvent.KEYCODE_PROG_YELLOW to "AMARELO",
            KeyEvent.KEYCODE_PROG_BLUE to "AZUL", KeyEvent.KEYCODE_SETTINGS to "SETUP", KeyEvent.KEYCODE_ALL_APPS to "APPS", KeyEvent.KEYCODE_APP_SWITCH to "APPS",
            KeyEvent.KEYCODE_GUIDE to "GUIA", KeyEvent.KEYCODE_TV to "TV")
    }
}
