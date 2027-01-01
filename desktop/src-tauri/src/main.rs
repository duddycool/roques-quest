#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

const SAVE_MAX_BYTES: usize = 262_144;

fn save_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("roques-quest-save.json"))
}

#[tauri::command]
fn read_game_save(app: AppHandle) -> Result<Option<String>, String> {
    let path = save_path(&app)?;
    match fs::metadata(&path) {
        Ok(meta) if meta.len() > SAVE_MAX_BYTES as u64 => Err("Archivo de progreso demasiado grande".into()),
        Ok(_) => fs::read_to_string(path).map(Some).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn write_game_save(app: AppHandle, data: String) -> Result<(), String> {
    if data.len() > SAVE_MAX_BYTES {
        return Err("Archivo de progreso demasiado grande".into());
    }
    let parsed: serde_json::Value = serde_json::from_str(&data).map_err(|e| e.to_string())?;
    if !parsed.is_object() { return Err("Formato de progreso inválido".into()); }
    let path = save_path(&app)?;
    let parent = path.parent().ok_or("Ruta de progreso inválida")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
fn toggle_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    let enabled = !window.is_fullscreen().map_err(|e| e.to_string())?;
    window.set_fullscreen(enabled).map_err(|e| e.to_string())?;
    Ok(enabled)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![read_game_save, write_game_save, toggle_fullscreen])
        .run(tauri::generate_context!())
        .expect("No se pudo iniciar Roque's Quest");
}
