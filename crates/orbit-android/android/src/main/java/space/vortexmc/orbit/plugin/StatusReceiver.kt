package space.vortexmc.orbit.plugin

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Where Android's installer reports. Not exported: only Orbit's own PendingIntent reaches it. */
class StatusReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Jobs.status(context.applicationContext, intent.getIntExtra(JOB, 0), intent)
    }

    companion object {
        const val JOB = "space.vortexmc.orbit.plugin.JOB"
    }
}
