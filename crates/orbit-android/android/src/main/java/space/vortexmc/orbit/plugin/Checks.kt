package space.vortexmc.orbit.plugin

import android.content.pm.PackageInstaller

/** What Android says about an APK file or an installed app. */
data class Pkg(
    val name: String,
    val versionName: String?,
    val versionCode: Long,
    /** SHA-256 of the current signing certificates, lowercase hex. */
    val signers: List<String>,
    val minSdk: Int = 1,
)

/** What the catalog and the feed say the download has to be. */
data class Wanted(
    /** The app's name, for the messages. */
    val label: String,
    val packageName: String,
    val certSha256: String,
    val version: String,
    /** Ledger writes its versions as `versionName.versionCode`. */
    val codeInVersion: Boolean,
)

fun removeFirst(label: String) =
    "Remove the old copy first. The installed $label was signed with a different key, so Android " +
        "cannot update it. Removing it also deletes its data on this phone."

/** Why [apk] must not be installed, or null when it may. */
fun refusal(wanted: Wanted, sdk: Int, apk: Pkg, installed: Pkg?): String? {
    val label = wanted.label
    val cert = listOf(wanted.certSha256.lowercase())
    val version =
        if (wanted.codeInVersion) "${apk.versionName}.${apk.versionCode}" else apk.versionName
    return when {
        apk.name != wanted.packageName -> "The download is not $label, so it was not installed."
        apk.signers != cert ->
            "The download is not signed by the maker of $label, so it was not installed."
        version != wanted.version ->
            "The download is not $label ${wanted.version}, so it was not installed."
        apk.minSdk > sdk -> "$label needs a newer version of Android."
        installed != null && installed.signers != cert -> removeFirst(label)
        installed != null && installed.versionCode > apk.versionCode ->
            "The installed $label is newer than this download, so nothing was changed."
        else -> null
    }
}

/** What to say when Android's installer answers [status], a `PackageInstaller.STATUS_*`. */
fun failure(label: String, removing: Boolean, status: Int, detail: String?): String =
    when {
        status == PackageInstaller.STATUS_FAILURE_ABORTED ->
            if (removing) "$label was not removed: it was cancelled."
            else "$label was not installed: it was cancelled."
        removing -> "Android could not remove $label. Try again from the phone's settings."
        status == PackageInstaller.STATUS_FAILURE_CONFLICT ->
            if (detail?.contains("UPDATE_INCOMPATIBLE") == true) removeFirst(label)
            else "$label clashes with an app already on this phone, so it was not installed."
        status == PackageInstaller.STATUS_FAILURE_STORAGE ->
            "There is not enough space to install $label. Free some space and try again."
        status == PackageInstaller.STATUS_FAILURE_BLOCKED -> "The phone blocked installing $label."
        status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "$label does not work on this phone."
        status == PackageInstaller.STATUS_FAILURE_INVALID ->
            "Android says the download of $label is damaged. Try again."
        else -> "Android could not install $label. Try again."
    }
