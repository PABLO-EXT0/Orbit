pub mod commands;
pub mod jobs;
pub mod platform;
pub mod schedule;
pub mod self_update;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.plugin(orbit_android::init());
    // Task 8: register the updater plugin here on desktop (see self_update.rs).
    builder
        .run(tauri::generate_context!())
        .expect("Orbit failed to start");
}
