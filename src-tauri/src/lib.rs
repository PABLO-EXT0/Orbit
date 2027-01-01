pub mod commands;
pub mod jobs;
pub mod platform;
pub mod schedule;
pub mod self_update;

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{Manager, WindowEvent};

use crate::jobs::Hub;

/// How often coming back to the window looks at the installed apps again.
const RESCAN_EVERY: Duration = Duration::from_secs(5);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.plugin(orbit_android::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    let scanned_at = Mutex::new(Instant::now());
    builder
        .setup(|app| {
            let hub = Hub::new(app.handle().clone())?;
            app.manage(hub.clone());
            hub.take_place();
            schedule::start(hub);
            #[cfg(target_os = "linux")]
            if let (Some(appimage), Ok(data)) =
                (std::env::var_os("APPIMAGE"), app.path().data_dir())
            {
                platform::own_entry::correct(&data, appimage.as_ref());
            }
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                window.with_webview(|webview| {
                    use webkit2gtk::WebViewExt;
                    // A crashed page leaves a bare window. Load it again without 3D, and only once.
                    webview
                        .inner()
                        .connect_web_process_terminated(|view, reason| {
                            eprintln!("Skydock's page stopped ({reason:?}).");
                            if let Some(url) = view.uri().filter(|url| !url.contains("?flat")) {
                                view.load_uri(&format!("{url}?flat"));
                            }
                        });
                })?;
            }
            Ok(())
        })
        // The apps update themselves too, so look again when Orbit gets the focus.
        .on_window_event(move |window, event| {
            if !matches!(event, WindowEvent::Focused(true)) {
                return;
            }
            let mut last = scanned_at.lock().unwrap_or_else(|e| e.into_inner());
            if last.elapsed() < RESCAN_EVERY {
                return;
            }
            *last = Instant::now();
            if let Some(hub) = window.try_state::<Arc<Hub>>() {
                let hub = hub.inner().clone();
                tauri::async_runtime::spawn(async move {
                    hub.scan().await;
                    hub.emit();
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::snapshot,
            commands::check,
            commands::install,
            commands::update_all,
            commands::running,
            commands::cancel,
            commands::ask_again,
            commands::stop_asking,
            commands::open,
            commands::remove,
            commands::rollback,
            commands::set_setting,
            commands::notes,
            commands::update_self,
        ])
        .run(tauri::generate_context!())
        .expect("Skydock failed to start");
}
