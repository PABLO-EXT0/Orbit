//! The check at start when the last one is over a day old, then daily; after an
//! error it is tried again 15 minutes later.

use std::sync::Arc;
use std::time::Duration;

use crate::jobs::Hub;

/// Looks at the clock every minute, so that a computer that slept still checks.
pub fn start(hub: Arc<Hub>) {
    tauri::async_runtime::spawn(async move {
        hub.ready().await;
        hub.emit();
        loop {
            if hub.check_due() {
                hub.check().await;
            }
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
    });
}
