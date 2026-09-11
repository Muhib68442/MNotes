use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection};
use serde::Serialize;

const MAX_RECENT: i64 = 20;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFile {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub last_opened: i64,
}

pub struct RecentFilesDb {
    conn: Connection,
}

impl RecentFilesDb {
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Could not create data directory: {e}"))?;
        }
        let conn = Connection::open(db_path)
            .map_err(|e| format!("Could not open database: {e}"))?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS recent_files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                path TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                last_opened INTEGER NOT NULL
            );",
        )
        .map_err(|e| format!("Could not initialize database: {e}"))?;
        Ok(RecentFilesDb { conn })
    }

    fn now() -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0)
    }

    fn base_name(path: &str) -> String {
        Path::new(path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string())
    }

    pub fn add(&mut self, path: &str) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO recent_files (path, name, last_opened) VALUES (?1, ?2, ?3)
                 ON CONFLICT(path) DO UPDATE SET name = excluded.name, last_opened = excluded.last_opened",
                params![path, Self::base_name(path), Self::now()],
            )
            .map_err(|e| format!("Could not record recent file: {e}"))?;
        self.conn
            .execute(
                "DELETE FROM recent_files WHERE id NOT IN (
                    SELECT id FROM recent_files ORDER BY last_opened DESC LIMIT ?1
                )",
                params![MAX_RECENT],
            )
            .map_err(|e| format!("Could not trim recent files: {e}"))?;
        Ok(())
    }

    pub fn list(&mut self) -> Result<Vec<RecentFile>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, path, name, last_opened FROM recent_files ORDER BY last_opened DESC LIMIT ?1",
            )
            .map_err(|e| format!("Could not query recent files: {e}"))?;
        let rows = stmt
            .query_map(params![MAX_RECENT], |row| {
                Ok(RecentFile {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    name: row.get(2)?,
                    last_opened: row.get(3)?,
                })
            })
            .map_err(|e| format!("Could not read recent files: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("Could not read recent row: {e}"))?);
        }
        Ok(out)
    }

    pub fn clear(&mut self) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM recent_files", [])
            .map_err(|e| format!("Could not clear recent files: {e}"))?;
        Ok(())
    }
}