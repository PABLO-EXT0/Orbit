package space.vortexmc.orbit.plugin

import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import java.io.File
import java.security.MessageDigest

/** Both flags: some Android versions leave `signingInfo` empty for a file. */
@Suppress("DEPRECATION")
private val SIGNERS = PackageManager.GET_SIGNATURES or
    (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else 0)

/** The installed app, or null when it is not installed (or not listed in `<queries>`). */
fun PackageManager.installedPkg(name: String): Pkg? =
    try {
        getPackageInfo(name, SIGNERS).toPkg()
    } catch (e: PackageManager.NameNotFoundException) {
        null
    }

fun PackageManager.archivePkg(apk: File): Pkg? = getPackageArchiveInfo(apk.path, SIGNERS)?.toPkg()

@Suppress("DEPRECATION")
private fun PackageInfo.toPkg() = Pkg(
    name = packageName,
    versionName = versionName,
    versionCode =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) longVersionCode else versionCode.toLong(),
    signers = currentSigners().map(::sha256),
    minSdk = applicationInfo?.minSdkVersion ?: 1,
)

@Suppress("DEPRECATION")
private fun PackageInfo.currentSigners(): List<Signature> {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        signingInfo?.let { info ->
            val found =
                if (info.hasMultipleSigners()) info.apkContentsSigners
                // The history runs from the oldest key to the current one.
                else info.signingCertificateHistory?.takeLast(1)?.toTypedArray()
            if (!found.isNullOrEmpty()) return found.toList()
        }
    }
    return signatures?.toList().orEmpty()
}

private fun sha256(signature: Signature): String =
    MessageDigest.getInstance("SHA-256")
        .digest(signature.toByteArray())
        .joinToString("") { "%02x".format(it) }
