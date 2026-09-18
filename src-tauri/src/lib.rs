mod db;

use db::{RecentFile, RecentFilesDb};
use base64::Engine;
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use tauri::{Manager, State};

fn sanitize_unsaved_id(id: &str) -> String {
    id.chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect()
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    if path.is_empty() || !Path::new(&path).exists() {
        return Err("File not found".to_string());
    }
    fs::read_to_string(&path).map_err(|e| format!("Could not read file: {e}"))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct FileTimestamps {
    modified_ms: u64,
    size: u64,
}

#[tauri::command]
fn file_metadata(path: String) -> Result<Option<FileTimestamps>, String> {
    let meta = match fs::metadata(&path) {
        Ok(m) => m,
        Err(_) => return Ok(None),
    };
    use std::time::SystemTime;
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(Some(FileTimestamps {
        modified_ms,
        size: meta.len(),
    }))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct FileEntry {
    name: String,
    path: String,
    is_dir: bool,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectoryListing {
    path: String,
    parent: Option<String>,
    entries: Vec<FileEntry>,
}

struct AppState {
    db: Mutex<RecentFilesDb>,
}

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("Could not save file: {e}"))
}

#[tauri::command]
fn read_binary_file(path: String) -> Result<Vec<u8>, String> {
    if !Path::new(&path).exists() {
        return Err("File not found".to_string());
    }
    fs::read(&path).map_err(|e| format!("Could not read file: {e}"))
}

#[tauri::command]
fn read_binary_file_b64(path: String) -> Result<String, String> {
    if !Path::new(&path).exists() {
        return Err("File not found".to_string());
    }
    let bytes = fs::read(&path).map_err(|e| format!("Could not read file: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

#[tauri::command]
fn write_export_file(path: String, contents_b64: String) -> Result<(), String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&contents_b64)
        .map_err(|e| format!("Could not decode export: {e}"))?;
    fs::write(&path, bytes).map_err(|e| format!("Could not write export: {e}"))
}

fn image_mime(ext: Option<&str>) -> Option<&'static str> {
    match ext {
        Some("png") => Some("image/png"),
        Some("jpg") | Some("jpeg") => Some("image/jpeg"),
        Some("gif") => Some("image/gif"),
        Some("webp") => Some("image/webp"),
        Some("bmp") => Some("image/bmp"),
        Some("ico") => Some("image/x-icon"),
        Some("svg") => Some("image/svg+xml"),
        _ => None,
    }
}

#[tauri::command]
fn image_data_url(path: String) -> Result<String, String> {
    let ext = Path::new(&path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    let mime = image_mime(ext.as_deref())
        .ok_or_else(|| "Unsupported image type".to_string())?;
    let bytes = fs::read(&path).map_err(|e| format!("Could not read image: {e}"))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{mime};base64,{b64}"))
}

#[tauri::command]
fn save_unsaved_text(app: tauri::AppHandle, id: String, content: String) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data directory: {e}"))?
        .join("unsaved");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create unsaved directory: {e}"))?;
    let path = dir.join(format!("{}.txt", sanitize_unsaved_id(&id)));
    fs::write(&path, content).map_err(|e| format!("Could not save unsaved note: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn delete_unsaved_text(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data directory: {e}"))?
        .join("unsaved");
    let path = dir.join(format!("{}.txt", sanitize_unsaved_id(&id)));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Could not delete unsaved note: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn create_file(parent: String, name: String) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Filename cannot be empty".to_string());
    }
    let dir = Path::new(&parent);
    if !dir.is_dir() {
        return Err("Not a directory".to_string());
    }
    let mut candidate = dir.join(name);
    let mut n = 2;
    while candidate.exists() {
        candidate = dir.join(format!("{name} ({n})"));
        n += 1;
    }
    fs::write(&candidate, "").map_err(|e| format!("Could not create file: {e}"))?;
    Ok(candidate.to_string_lossy().into_owned())
}

#[tauri::command]
fn delete_file(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target.is_dir() {
        return Err("Cannot delete a directory".to_string());
    }
    if !target.exists() {
        return Err("File not found".to_string());
    }
    fs::remove_file(target).map_err(|e| format!("Could not delete file: {e}"))
}

#[tauri::command]
fn rename_path(old_path: String, new_name: String) -> Result<String, String> {
    let new_name = new_name.trim();
    if new_name.is_empty() {
        return Err("Name cannot be empty".to_string());
    }
    let old = Path::new(&old_path);
    let parent = old.parent().ok_or_else(|| "Invalid path".to_string())?;
    let new_path = parent.join(new_name);
    if new_path == old {
        return Ok(old_path);
    }
    if new_path.exists() {
        return Err("A file or folder with that name already exists".to_string());
    }
    fs::rename(&old, &new_path).map_err(|e| format!("Could not rename: {e}"))?;
    Ok(new_path.to_string_lossy().into_owned())
}

#[tauri::command]
fn list_directory(path: String) -> Result<DirectoryListing, String> {
    let dir = Path::new(&path);
    if !dir.is_dir() {
        return Err("Path is not a directory".to_string());
    }
    let mut entries: Vec<FileEntry> = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| format!("Could not read directory: {e}"))? {
        let entry = entry.map_err(|e| format!("Could not read directory entry: {e}"))?;
        let file_name = entry.file_name();
        let Some(name) = file_name.to_str() else {
            continue;
        };
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if name.starts_with('.') {
            continue;
        }
        entries.push(FileEntry {
            name: name.to_string(),
            path: entry.path().to_string_lossy().into_owned(),
            is_dir,
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    let parent = dir.parent().map(|p| p.to_string_lossy().into_owned());
    Ok(DirectoryListing { path, parent, entries })
}

#[tauri::command]
fn get_recent_files(state: State<'_, AppState>) -> Result<Vec<RecentFile>, String> {
    state
        .db
        .lock()
        .map_err(|_| "Could not lock database".to_string())?
        .list()
}

#[tauri::command]
fn add_recent_file(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state
        .db
        .lock()
        .map_err(|_| "Could not lock database".to_string())?
        .add(&path)
}

#[tauri::command]
fn clear_recent_files(state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .lock()
        .map_err(|_| "Could not lock database".to_string())?
        .clear()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app data directory: {e}"))?;
            let db = RecentFilesDb::open(&data_dir.join("mnote.db"))?;
            app.manage(AppState {
                db: Mutex::new(db),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_text_file,
            read_binary_file,
            read_binary_file_b64,
            file_metadata,
            write_text_file,
            image_data_url,
            save_unsaved_text,
            delete_unsaved_text,
            rename_path,
            create_file,
            delete_file,
            write_export_file,
            list_directory,
            get_recent_files,
            add_recent_file,
            clear_recent_files
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}