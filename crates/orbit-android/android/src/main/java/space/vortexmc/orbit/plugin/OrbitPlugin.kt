package space.vortexmc.orbit.plugin

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.IntentSender
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.graphics.drawable.toBitmap
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.util.concurrent.Executors

@InvokeArg
class PackageArgs {
    lateinit var packageName: String
    lateinit var label: String
}

@InvokeArg
class InstallArgs {
    lateinit var packageName: String
    lateinit var label: String
    lateinit var certSha256: String
    lateinit var path: String
    lateinit var version: String
    var codeInVersion: Boolean = false
}

@InvokeArg
class LabelArgs {
    lateinit var label: String
}

@InvokeArg
class NotifyArgs {
    lateinit var title: String
    lateinit var body: String
}

private const val CHANNEL = "updates"

/** Installed packages, install, open, remove. Only Rust calls these. */
@TauriPlugin
class OrbitPlugin(private val activity: Activity) : Plugin(activity) {
    /** Hashing and copying a large APK must stay off the main thread. */
    private val worker = Executors.newSingleThreadExecutor()
    private val context = activity.applicationContext

    override fun onResume(activity: AppCompatActivity) = Jobs.resumed(activity)

    override fun onPause(activity: AppCompatActivity) {
        Jobs.paused = true
    }

    @Command
    fun info(invoke: Invoke) {
        val args = invoke.parseArgs(PackageArgs::class.java)
        worker.execute {
            try {
                val found = context.packageManager.installedPkg(args.packageName)
                val result = JSObject()
                result.put("installed", found != null)
                result.put("versionName", found?.versionName ?: "")
                result.put("versionCode", found?.versionCode ?: 0L)
                result.put("certSha256", found?.signers?.singleOrNull() ?: "")
                invoke.resolve(result)
            } catch (e: Exception) {
                invoke.reject("Android could not look up ${args.label}.")
            }
        }
    }

    @Command
    fun install(invoke: Invoke) {
        val args = invoke.parseArgs(InstallArgs::class.java)
        worker.execute {
            try {
                start(invoke, args)
            } catch (e: Exception) {
                invoke.reject("${args.label} could not be handed to Android's installer. Try again.")
            }
        }
    }

    private fun start(invoke: Invoke, args: InstallArgs) {
        val packages = context.packageManager
        val apk = File(args.path)
        val archive = packages.archivePkg(apk)
            ?: return invoke.reject("The download of ${args.label} is not a readable app. Try again.")
        val wanted = Wanted(
            args.label, args.packageName, args.certSha256, args.version, args.codeInVersion,
        )
        refusal(wanted, Build.VERSION.SDK_INT, archive, packages.installedPkg(args.packageName))
            ?.let { return invoke.reject(it) }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packages.canRequestPackageInstalls()) {
            Jobs.onMain {
                runCatching {
                    activity.startActivity(
                        Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:${context.packageName}"),
                        )
                    )
                }
                invoke.reject("Allow Skydock to install apps in the phone's settings, then try again.")
            }
            return
        }

        val id = session(args.packageName, apk)
        Jobs.onMain { commit(Jobs.add(context, invoke, args.label, id, args.packageName, apk)) }
    }

    /** A session with the file written into it, not committed yet. */
    private fun session(packageName: String, apk: File): Int {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        // Android then refuses the session if the file is a different package.
        params.setAppPackageName(packageName)
        params.setSize(apk.length())
        // No update ownership: each app's own updater has to keep working.
        val id = installer.createSession(params)
        try {
            installer.openSession(id).use { session ->
                session.openWrite("app.apk", 0, apk.length()).use { out ->
                    apk.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
            }
        } catch (e: Exception) {
            Jobs.abandon(context, id)
            throw e
        }
        return id
    }

    /** Makes Android ask about the job's session. */
    private fun commit(job: Jobs.Job) {
        val id = job.session ?: return
        try {
            context.packageManager.packageInstaller.openSession(id).use { it.commit(report(job.id)) }
        } catch (e: Exception) {
            Jobs.fail(context, job, "${job.label} could not be installed. Try again.")
        }
    }

    /** A question that was lost cannot be shown twice for sure, so it gets a new session. */
    @Command
    fun askAgain(invoke: Invoke) {
        val args = invoke.parseArgs(LabelArgs::class.java)
        Jobs.onMain {
            val job = Jobs.waiting(args.label)
            val name = job?.packageName
            val apk = job?.apk
            if (job == null || name == null || apk == null) {
                invoke.resolve()
                return@onMain
            }
            worker.execute {
                try {
                    val id = session(name, apk)
                    Jobs.onMain {
                        if (Jobs.renew(context, job, id)) commit(job) else Jobs.abandon(context, id)
                        invoke.resolve()
                    }
                } catch (e: Exception) {
                    invoke.reject("Android could not be asked again. Press Not now and try again.")
                }
            }
        }
    }

    @Command
    fun stopAsking(invoke: Invoke) {
        val args = invoke.parseArgs(LabelArgs::class.java)
        Jobs.onMain {
            Jobs.waiting(args.label)?.let { Jobs.fail(context, it, "stopped") }
            invoke.resolve()
        }
    }

    @Command
    fun open(invoke: Invoke) {
        val args = invoke.parseArgs(PackageArgs::class.java)
        Jobs.onMain {
            val start = context.packageManager.getLaunchIntentForPackage(args.packageName)
            try {
                requireNotNull(start)
                activity.startActivity(start)
                invoke.resolve()
            } catch (e: Exception) {
                invoke.reject("${args.label} could not be opened.")
            }
        }
    }

    @Command
    fun remove(invoke: Invoke) {
        val args = invoke.parseArgs(PackageArgs::class.java)
        Jobs.onMain {
            val packages = context.packageManager
            if (packages.installedPkg(args.packageName) == null) {
                invoke.reject("${args.label} is not installed.")
                return@onMain
            }
            val job = Jobs.add(context, invoke, args.label, null)
            try {
                packages.packageInstaller.uninstall(args.packageName, report(job.id))
            } catch (e: Exception) {
                Jobs.fail(context, job, "Android could not remove ${args.label}. Try again.")
            }
        }
    }

    @Command
    fun metered(invoke: Invoke) {
        val result = JSObject()
        val network = context.getSystemService(ConnectivityManager::class.java)
        result.put("metered", network?.isActiveNetworkMetered ?: false)
        invoke.resolve(result)
    }

    /** One silent notification; a new one replaces the last. */
    @Command
    fun notify(invoke: Invoke) {
        val args = invoke.parseArgs(NotifyArgs::class.java)
        Jobs.onMain {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
                    PackageManager.PERMISSION_GRANTED
                ) {
                    // Shown from the next check on, if the person says yes.
                    activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
                    invoke.reject("Notifications are not allowed.")
                    return@onMain
                }
                val manager = context.getSystemService(NotificationManager::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    // Low importance never makes a sound.
                    manager.createNotificationChannel(
                        NotificationChannel(CHANNEL, "Updates", NotificationManager.IMPORTANCE_LOW)
                    )
                }
                val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
                val notification = NotificationCompat.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.ic_status)
                    // The app's own icon in full color, always the installed version's.
                    .setLargeIcon(context.packageManager.getApplicationIcon(context.applicationInfo).toBitmap(192, 192))
                    .setContentTitle(args.title)
                    .setContentText(args.body)
                    .setSilent(true)
                    .setAutoCancel(true)
                    .setContentIntent(
                        PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE)
                    )
                    .build()
                manager.notify(1, notification)
                invoke.resolve()
            } catch (e: Exception) {
                invoke.reject("The notification could not be shown.")
            }
        }
    }

    private fun report(job: Int): IntentSender {
        // Mutable: the installer adds its status to the intent, which names our receiver.
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(
            context,
            job,
            Intent(context, StatusReceiver::class.java).putExtra(StatusReceiver.JOB, job),
            PendingIntent.FLAG_UPDATE_CURRENT or mutable,
        ).intentSender
    }
}
