use std::{fs, path::PathBuf, time::Duration};

use anyhow::{Context, Result, bail};
use clap::Parser;
use librqbit::{AddTorrent, Session};

#[derive(Parser)]
#[command(version, about = "Descarga y comparte un torrent desde la terminal")]
struct Args {
    /// Ruta a un archivo .torrent o enlace magnet
    origen: String,

    /// Carpeta donde guardar los archivos
    #[arg(short, long, default_value = "descargas")]
    destino: PathBuf,

    /// Seguir compartiendo tras completar la descarga hasta pulsar Ctrl+C
    #[arg(long)]
    compartir: bool,
}

#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();
    let source = if args.origen.starts_with("magnet:") {
        AddTorrent::from_url(args.origen.as_str())
    } else {
        AddTorrent::from_local_filename(&args.origen).context("No se pudo leer el .torrent")?
    };
    fs::create_dir_all(&args.destino)
        .with_context(|| format!("No se pudo abrir la carpeta {}", args.destino.display()))?;
    let session = Session::new(args.destino.clone()).await?;
    let transfer = async {
        eprintln!("Abriendo torrent. Destino: {}", args.destino.display());
        let handle = session.add_torrent(source, None).await?
            .into_handle().context("El motor no devolvió la descarga")?;
        let mut complete = false;
        loop {
            let stats = handle.stats();
            if let Some(error) = stats.error {
                bail!("Error del torrent: {error}");
            }
            if stats.finished && !complete {
                eprintln!("Descarga completada.");
                if !args.compartir {
                    break;
                }
                eprintln!("Compartiendo hasta que pulses Ctrl+C.");
                complete = true;
            }
            if complete {
                eprintln!("Compartido: {:.1} MiB", stats.uploaded_bytes as f64 / 1048576.0);
            } else if stats.total_bytes > 0 {
                let percent = 100.0 * stats.progress_bytes as f64 / stats.total_bytes as f64;
                eprintln!("{percent:.1}%  |  {} de {} bytes", stats.progress_bytes, stats.total_bytes);
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
        Ok(())
    };
    let result = tokio::select! {
        result = transfer => result,
        signal = tokio::signal::ctrl_c() => {
            signal.context("No se pudo recibir Ctrl+C")?;
            eprintln!("Cerrando la sesión.");
            Ok(())
        }
    };
    session.stop().await;
    result
}
