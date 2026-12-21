# Mis Notas

Aplicación de notas local-first para Windows, escrita en Rust con una interfaz nativa declarativa hecha con Slint.

Incluye:

- Sidebar con notas y carpetas.
- Pestañas para notas abiertas, con cierre individual.
- Búsqueda por título y contenido.
- Crear, seleccionar, renombrar, eliminar y mover notas entre carpetas.
- Abrir archivos `.mynotes` y usar “Guardar como”.
- Copia `.bak`, recuperación desde `.tmp` e historial de snapshots.
- Autoguardado en cada edición.
- Un único archivo `.mynotes` que se puede colocar en OneDrive.
- Guardado automático en cada edición.
- Interfaz oscura completamente propia, sin HTML, WebView ni Electron.

## Ejecutar en desarrollo

Necesitas tener instalado Rust con `rustup`.

```powershell
cargo run
```

## Generar el ejecutable optimizado

```powershell
cargo build --release
```

El ejecutable queda en:

```text
target-native\release\mis-notas.exe
```

También puedes abrirlo directamente desde PowerShell:

```powershell
Start-Process .\mis-notas.exe

El proyecto mantiene una única copia ejecutable en la raíz: `mis-notas.exe`. Cada release nueva sobrescribe ese archivo.
```

La aplicación usa `Documentos\MisNotas.mynotes`.

## Estado actual

Todavía faltan cifrado, papelera, Markdown avanzado, conflictos de OneDrive e instalador.
