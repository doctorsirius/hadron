# Cliente torrent en Rust

Aplicación de escritorio con Tauri 2 y librqbit. La interfaz está en `ui/` y los comandos Rust en `src-tauri/src/main.rs`. El cliente de terminal se conserva en `src/main.rs`.

## Ejecutar en Windows

Instala Rust estable con Cargo, las herramientas de compilación de Visual Studio con la carga de trabajo de C++ y WebView2 Runtime. Requisitos detallados en https://v2.tauri.app/start/prerequisites/.

Desde la carpeta del proyecto:

```powershell
cargo run --manifest-path src-tauri/Cargo.toml
```

Para generar el ejecutable de escritorio:

```powershell
cargo build --release --manifest-path src-tauri/Cargo.toml
```

Encontrarás el ejecutable en `src-tauri/target/release/torrent-escritorio.exe`. No hace falta instalar Node para esta interfaz.

## Uso

Pega un magnet o pulsa **Abrir archivo**. Elige la carpeta de destino y pulsa **Añadir**. Cada fila permite pausar o reanudar su transferencia. Al completar la descarga, el cliente sigue compartiendo mientras esté abierto.
