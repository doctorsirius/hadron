#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{path::PathBuf, sync::Arc};
use librqbit::{AddTorrent, AddTorrentOptions, Session};
use serde::Serialize;
use tauri::{Manager, State};

type Engine<'a> = State<'a, Arc<Session>>;

#[tauri::command]
async fn choose(folder: bool) -> Result<Option<PathBuf>, String> {
    let dialog = rfd::AsyncFileDialog::new();
    let result = if folder {
        dialog.pick_folder().await
    } else {
        dialog.add_filter("BitTorrent", &["torrent"]).pick_file().await
    };
    Ok(result.map(|file| file.path().to_owned()))
}

#[tauri::command]
async fn add(engine: Engine<'_>, source: String, destination: Option<String>) -> Result<(), String> {
    let input = if source.starts_with("magnet:") {
        AddTorrent::from_url(source)
    } else {
        if !std::path::Path::new(&source).extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("torrent")) {
            return Err("Selecciona un archivo .torrent o introduce un enlace magnet.".into());
        }
        AddTorrent::from_local_filename(&source).map_err(|e| e.to_string())?
    };
    let options = AddTorrentOptions { output_folder: destination, ..Default::default() };
    engine.add_torrent(input, Some(options)).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize)]
struct Transfer {
    id: usize,
    name: String,
    folder: PathBuf,
    downloaded: u64,
    total: u64,
    paused: bool,
    finished: bool,
    error: Option<String>,
}

#[derive(Serialize)]
struct TransferSnapshot {
    transfers: Vec<Transfer>,
    download_bytes_per_second: u64,
    upload_bytes_per_second: u64,
}

#[tauri::command]
fn transfers(engine: Engine<'_>) -> TransferSnapshot {
    let transfers = engine.with_torrents(|items| items.map(|(id, torrent)| {
        let stats = torrent.stats();
        Transfer {
            id,
            name: torrent.name().unwrap_or_else(|| format!("Torrent {id}")),
            folder: torrent.output_folder().to_owned(),
            downloaded: stats.progress_bytes,
            total: stats.total_bytes,
            paused: torrent.is_paused(),
            finished: stats.finished,
            error: stats.error,
        }
    }).collect());
    let session = engine.stats_snapshot();
    TransferSnapshot {
        transfers,
        download_bytes_per_second: session.download_speed.as_bytes(),
        upload_bytes_per_second: session.upload_speed.as_bytes(),
    }
}

#[tauri::command]
async fn set_paused(engine: Engine<'_>, id: usize, paused: bool) -> Result<(), String> {
    let handle = engine.with_torrents(|items| {
        for (key, torrent) in items {
            if key == id {
                return Some(Arc::clone(torrent));
            }
        }
        None
    }).ok_or("Torrent desconocido")?;
    let result = if paused { engine.pause(&handle).await } else { engine.unpause(&handle).await };
    result.map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let path = app.path().download_dir()?.join("Torrents");
            std::fs::create_dir_all(&path)?;
            let session = tauri::async_runtime::block_on(Session::new(path))?;
            app.manage(session);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![choose, add, transfers, set_paused])
        .build(tauri::generate_context!())
        .expect("No se pudo iniciar la aplicación")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                let session = app.state::<Arc<Session>>();
                tauri::async_runtime::block_on(session.stop());
            }
        });
}
