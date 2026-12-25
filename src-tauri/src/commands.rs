//! What the interface can ask for; the list is in PLAN.md. It sends app ids and
//! setting names only, and errors are sentences for the person.

use std::sync::Arc;

use orbit_core::types::{CheckReport, Release, Snapshot};
use tauri::State;

use crate::jobs::{Hub, IfOpen};
use crate::self_update;

type Result = std::result::Result<(), String>;
type Orbit<'a> = State<'a, Arc<Hub>>;

#[tauri::command]
pub async fn snapshot(hub: Orbit<'_>) -> std::result::Result<Snapshot, String> {
    Ok(hub.snapshot().await)
}

#[tauri::command]
pub async fn check(hub: Orbit<'_>) -> std::result::Result<CheckReport, String> {
    hub.ready().await;
    Ok(hub.check().await)
}

#[tauri::command]
pub async fn install(hub: Orbit<'_>, id: String, close: bool) -> Result {
    hub.ready().await;
    hub.install(&id, if_open(close))
}

#[tauri::command]
pub async fn update_all(hub: Orbit<'_>, close: bool) -> Result {
    hub.ready().await;
    hub.update_all(if_open(close))
}

/// `close` is the person's yes to closing an app that is open.
fn if_open(close: bool) -> IfOpen {
    if close {
        IfOpen::Close
    } else {
        IfOpen::Refuse
    }
}

/// The ids of the apps that are open, so that it can be asked first.
#[tauri::command]
pub async fn running(hub: Orbit<'_>) -> std::result::Result<Vec<String>, String> {
    hub.ready().await;
    Ok(hub.running().await)
}

#[tauri::command]
pub async fn cancel(hub: Orbit<'_>, id: String) -> Result {
    hub.cancel(&id)
}

#[tauri::command]
pub async fn ask_again(hub: Orbit<'_>, id: String) -> Result {
    hub.ask_again(&id).await
}

#[tauri::command]
pub async fn stop_asking(hub: Orbit<'_>, id: String) -> Result {
    hub.stop_asking(&id).await
}

#[tauri::command]
pub async fn open(hub: Orbit<'_>, id: String) -> Result {
    hub.open(&id).await
}

#[tauri::command]
pub async fn remove(hub: Orbit<'_>, id: String) -> Result {
    hub.change(&id, false).await
}

#[tauri::command]
pub async fn rollback(hub: Orbit<'_>, id: String) -> Result {
    hub.change(&id, true).await
}

#[tauri::command]
pub async fn set_setting(hub: Orbit<'_>, key: String, value: bool) -> Result {
    hub.set_setting(&key, value)
}

#[tauri::command]
pub async fn notes(hub: Orbit<'_>, id: String) -> std::result::Result<Vec<Release>, String> {
    hub.notes(&id).await
}

#[tauri::command]
pub async fn update_self(hub: Orbit<'_>) -> Result {
    self_update::install(&hub).await
}
