mod ai;
mod task;
mod audio;
mod bubble;
mod clipboard;
mod config;
mod commands;
mod preview;
mod shortcut;
mod tray;
mod updater;
mod backup;
mod local_api;
mod learning;
mod usage;
mod timing;
#[cfg(target_os = "windows")]
mod screenshot_win32;

use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};
use config::ConfigManager;
use task::{ScreenshotSender, ScreenshotImageState};
use audio::recorder::AudioRecorder;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let recorder = Arc::new(AudioRecorder::new());

    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {}))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(recorder.clone())
        .manage(local_api::LocalApiManager::new())
        .invoke_handler(tauri::generate_handler![
            commands::get_config,
            commands::save_config,
            commands::copy_builtin_prompt,
            commands::is_builtin_prompt_path,
            commands::create_user_prompt_file,
            commands::set_launch_at_login,
            commands::get_launch_at_login,
            updater::check_update,
            updater::download_update,
            updater::install_and_restart,
            commands::get_history,
            commands::retry_record,
            commands::cancel_task,
            commands::get_usage_records,
            commands::clear_usage_records,
            commands::get_timing_records,
            commands::list_input_devices,
            commands::test_model_connectivity,
            commands::update_clipboard_text,
            learning::get_voice_learning_document,
            learning::save_voice_learning_document,
            learning::get_voice_learning_prompt_path,
            learning::get_voice_learning_draft,
            learning::regenerate_voice_learning,
            learning::apply_voice_learning_generated,
            learning::close_voice_learning_window,
            local_api::get_local_api_status,
            task::get_screenshot_image,
            task::submit_screenshot_crop,
            preview::set_preview_pinned,
            preview::close_preview_window,
            commands::test_s3_connection,
            commands::backup_to_s3,
            commands::list_s3_backups,
            commands::restore_from_s3,
            commands::backup_to_local,
            commands::restore_from_local,
        ])
        .setup(move |app| {
            let app_handle = app.handle().clone();

            // Keep app as menu bar accessory (no Dock icon)
            #[cfg(target_os = "macos")]
            {
                use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);

                let about_item = MenuItem::with_id(app, "app-about", "关于 ByeType", true, None::<&str>)?;
                let settings_item = MenuItem::with_id(app, "app-settings", "设置…", true, Some("CmdOrControl+,"))?;
                let app_submenu = Submenu::with_items(
                    app,
                    "ByeType",
                    true,
                    &[
                        &about_item,
                        &PredefinedMenuItem::separator(app)?,
                        &settings_item,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::hide(app, Some("隐藏 ByeType"))?,
                        &PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?,
                        &PredefinedMenuItem::show_all(app, Some("全部显示"))?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::quit(app, Some("退出 ByeType"))?,
                    ],
                )?;

                let edit_submenu = Submenu::with_items(
                    app,
                    "编辑",
                    true,
                    &[
                        &PredefinedMenuItem::undo(app, Some("撤销"))?,
                        &PredefinedMenuItem::redo(app, Some("重做"))?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::cut(app, Some("剪切"))?,
                        &PredefinedMenuItem::copy(app, Some("拷贝"))?,
                        &PredefinedMenuItem::paste(app, Some("粘贴"))?,
                        &PredefinedMenuItem::select_all(app, Some("全选"))?,
                    ],
                )?;

                let window_submenu = Submenu::with_items(
                    app,
                    "窗口",
                    true,
                    &[
                        &PredefinedMenuItem::minimize(app, Some("最小化"))?,
                        &PredefinedMenuItem::close_window(app, Some("关闭窗口"))?,
                    ],
                )?;

                let app_menu = Menu::with_items(app, &[&app_submenu, &edit_submenu, &window_submenu])?;
                app.set_menu(app_menu)?;
            }

            // Initialize ConfigManager (unified to app_data_dir)
            let data_dir = app.path().app_data_dir()
                .expect("Failed to resolve app_data_dir");
            let legacy_config_dir = app.path().config_dir().unwrap_or_default();
            let config_manager = ConfigManager::new(data_dir.clone(), legacy_config_dir);
            app.manage(config_manager);
            app.manage(learning::VoiceLearningManager::new(&data_dir));
            usage::init(&data_dir, app_handle.clone());
            timing::init(&data_dir, app_handle.clone());

            tray::create(&app_handle)
                .expect("Failed to create system tray");

            // Initialize TaskManager
            let prompts_dir = commands::resolve_prompts_dir_pub(&app_handle)
                .expect("Failed to resolve prompts_dir");
            let task_manager: task::SharedTaskManager =
                Arc::new(Mutex::new(task::TaskManager::new(&data_dir, prompts_dir)));
            app.manage(task_manager);
            app.manage::<ScreenshotSender>(Arc::new(Mutex::new(None)));
            app.manage::<ScreenshotImageState>(Arc::new(Mutex::new(None)));
            app.manage(updater::UpdateState::new(None));

            let local_api_handle = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                let config = local_api_handle.state::<ConfigManager>().get();
                let manager = local_api_handle.state::<local_api::LocalApiManager>();
                if let Err(error) = manager
                    .configure(local_api_handle.clone(), &config.local_api)
                    .await
                {
                    eprintln!("[LocalApi] Startup failed: {}", error);
                }
            });

            bubble::init(&app_handle)
                .expect("Failed to pre-create bubble window");

            shortcut::register(&app_handle, recorder.clone())
                .expect("Failed to register shortcut");

            // Settings window: hidden on startup, apply native macOS sidebar vibrancy
            if let Some(win) = app.get_webview_window("settings") {
                #[cfg(target_os = "macos")]
                {
                    let _ = win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
                    let _ = window_vibrancy::apply_vibrancy(
                        &win,
                        window_vibrancy::NSVisualEffectMaterial::Sidebar,
                        None,
                        None,
                    );
                }
                let _ = win.hide();
            }
            if let Some(win) = app.get_webview_window("learning") {
                let _ = win.hide();
            }

            // Auto-check for updates after a short delay
            let update_handle = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                updater::silent_check(update_handle).await;
            });

            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "app-settings" => {
                tray::show_settings(app);
            }
            "app-about" => {
                tray::show_settings(app);
                let _ = app.emit(
                    "navigate-to-tab",
                    crate::updater::NavigatePayload {
                        tab: "about".to_string(),
                    },
                );
            }
            _ => {}
        })
        .on_window_event(|window, event| {
            // Intercept settings window close: hide instead of destroy
            if window.label() == "settings" || window.label() == "learning" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                    #[cfg(target_os = "macos")]
                    let _ = window.app_handle().set_activation_policy(tauri::ActivationPolicy::Accessory);
                    #[cfg(target_os = "windows")]
                    let _ = window.set_skip_taskbar(true);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
