use std::fs;
use std::path::Path;

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    if path.is_empty() || !Path::new(&path).exists() {
        return Err("File not found".to_string());
    }
    fs::read_to_string(&path).map_err(|e| format!("Could not read file: {e}"))
}

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("Could not save file: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![read_text_file, write_text_file])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}