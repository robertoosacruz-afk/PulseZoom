package online.pulsezoom.launcher

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.content.pm.PackageManager
import android.view.accessibility.AccessibilityEvent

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

    override fun onInterrupt() {}
}
