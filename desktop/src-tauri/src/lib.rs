mod cloud;
mod engine;
mod media;
mod packs;
#[allow(warnings, clippy::all)]
mod speech_sys;
mod studio;
#[allow(warnings, clippy::all)]
mod voice_sys;
mod wav;
use cloud::{Cloud, Reply, Status};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
async fn cloud_status(c: State<'_, Cloud>) -> Result<Status, String> {
    Ok(c.status().await)
}
#[tauri::command]
async fn sign_in(app: AppHandle, c: State<'_, Cloud>, server: String, org: String) -> Result<Status, String> {
    let r = c.sign_in(&server, &org, |u| app.opener().open_url(u, None::<&str>).map_err(|_| "Couldn't open your browser.".to_string())).await;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_focus();
    }
    r
}
#[tauri::command]
fn cancel_sign_in(c: State<'_, Cloud>) {
    c.cancel()
}
#[tauri::command]
async fn sign_out(c: State<'_, Cloud>) -> Result<(), String> {
    c.sign_out().await;
    Ok(())
}
#[tauri::command]
async fn api(c: State<'_, Cloud>, method: String, path: String, body: Option<Value>) -> Result<Reply, String> {
    c.api(&method, &path, body).await
}
/// Writes only where the person chose in the system's own save window.
#[tauri::command]
async fn save_file(app: AppHandle, name: String, text: String) -> Result<bool, String> {
    let name: String = name.chars().filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()).collect();
    let Some(p) = app.dialog().file().set_file_name(name).blocking_save_file() else { return Ok(false) };
    std::fs::write(p.into_path().map_err(|e| e.to_string())?, text).map_err(|e| format!("Couldn't save the file: {e}"))?;
    Ok(true)
}

/// The same program, started by the app itself for one speech job at a time.
pub fn engine_main() -> i32 {
    engine::main()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data = std::env::var_os("SVARA_DATA").map(Into::into).unwrap_or(app.path().app_local_data_dir()?);
            app.manage(studio::Studio::open(data)?);
            app.manage(Cloud::load(app.path().app_config_dir()?.join("cloud.json")));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![cloud_status, sign_in, cancel_sign_in, sign_out, api, save_file, studio::boot, studio::save_settings, studio::save_project, studio::delete_project, studio::load_peaks, studio::packs_refresh, studio::pack_remove, studio::pick_video, studio::pick_save, studio::show_file, studio::open_link, studio::start, studio::stop, studio::check_log, studio::check_done])
        .build(tauri::generate_context!())
        .expect("Svara couldn't start")
        .run(|app, e| {
            if let tauri::RunEvent::Exit = e {
                app.state::<studio::Studio>().stop_all();
            }
        });
}
