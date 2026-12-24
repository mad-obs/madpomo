// no console window behind the app
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, WebviewWindowBuilder};
use tauri_plugin_notification::NotificationExt;

fn bring_forward(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        // has to be the first plugin: a second launch stops here
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            bring_forward(app)
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let config = app.config().app.windows[0].clone();

            WebviewWindowBuilder::from_config(app.handle(), &config)?
                // the window only ever shows the app's own files
                .on_navigation(|url| {
                    url.scheme() == "blob" || url.host_str() == Some("tauri.localhost")
                })
                .on_new_window(|_url, _features| NewWindowResponse::Deny)
                // the page title carries the clock, so the taskbar shows it too
                .on_document_title_changed(|window, title| {
                    let _ = window.set_title(&title);
                })
                .build()?;

            // a click on a notification opens the app it came from
            let handle = app.handle().clone();
            app.notification().on_action(move |_action| bring_forward(&handle))?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("madpomo could not start");
}
