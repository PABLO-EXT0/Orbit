package space.vortexmc.orbit.plugin

import android.app.Activity
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Plugin

/** Installed packages, install, open, remove. Task 7 adds the commands. */
@TauriPlugin
class OrbitPlugin(activity: Activity) : Plugin(activity)
