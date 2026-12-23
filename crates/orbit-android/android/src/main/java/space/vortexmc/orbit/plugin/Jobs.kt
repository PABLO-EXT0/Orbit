package space.vortexmc.orbit.plugin

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Handler
import android.os.Looper
import app.tauri.plugin.Invoke

/** How long Android and the person have to answer. */
private const val ANSWER_MS = 10 * 60 * 1000L

/**
 * The one install or removal that is waiting for Android. Its answer arrives in
 * [StatusReceiver]. Everything here runs on the main thread.
 */
internal object Jobs {
    class Job(
        val id: Int,
        val invoke: Invoke,
        val label: String,
        /** The session to abandon if this job is given up; null for a removal. */
        val session: Int?,
    ) {
        /** Android's question, kept until Orbit is in front and may show it. */
        var question: Intent? = null
    }

    private val main = Handler(Looper.getMainLooper())
    private var job: Job? = null
    private var inFront: Context? = null

    /** Starts from the clock, so a late answer to an earlier run of Orbit matches nothing. */
    private var lastId = (System.currentTimeMillis() / 1000).toInt()

    var paused = false

    fun onMain(run: () -> Unit) {
        main.post(run)
    }

    /** A new job replaces one that never got an answer. */
    fun add(context: Context, invoke: Invoke, label: String, session: Int?): Job {
        job?.let { fail(context, it, "Android did not finish with ${it.label}. Try again.") }
        val added = Job(++lastId, invoke, label, session)
        job = added
        main.postDelayed({
            if (job === added) fail(context, added, "Android did not answer for $label. Try again.")
        }, ANSWER_MS)
        return added
    }

    fun fail(context: Context, failed: Job, message: String) {
        if (job !== failed) return
        job = null
        abandon(context, failed.session)
        failed.invoke.reject(message)
    }

    fun abandon(context: Context, session: Int?) {
        // Android throws for a session that is already over.
        if (session != null) runCatching { context.packageManager.packageInstaller.abandonSession(session) }
    }

    fun resumed(activity: Context) {
        paused = false
        inFront = activity
        job?.let { ask(activity, it) }
    }

    private fun ask(context: Context, asking: Job) {
        val question = asking.question ?: return
        asking.question = null
        try {
            context.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Exception) {
            fail(context, asking, "Android's installer could not be opened for ${asking.label}. Try again.")
        }
    }

    fun status(context: Context, id: Int, intent: Intent) {
        val current = job?.takeIf { it.id == id } ?: return
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val question = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                if (question == null) {
                    fail(context, current, "Android did not ask about ${current.label}. Try again.")
                    return
                }
                current.question = question
                // Android silently drops a window opened from the background.
                if (!paused) ask(inFront ?: context, current)
            }
            PackageInstaller.STATUS_SUCCESS -> {
                job = null
                current.invoke.resolve()
            }
            else -> fail(
                context,
                current,
                failure(
                    current.label,
                    current.session == null,
                    status,
                    intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE),
                ),
            )
        }
    }
}
