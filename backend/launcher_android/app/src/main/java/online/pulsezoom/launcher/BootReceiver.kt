package online.pulsezoom.launcher

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// Abre a Pulse Zoom assim que a TV Box termina de ligar (Android 10+ precisa da permissão "Sobrepor a outros apps").
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        ctx.startActivity(Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
    }
}
