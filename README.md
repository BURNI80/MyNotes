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

## Estado de la versión nativa de Slint

Todavía faltan cifrado, papelera, Markdown avanzado, conflictos de OneDrive e instalador.

## Releases de Windows y Android

El editor de `electron-app/` y la APK comprueban al arrancar la última release estable de [BURNI80/MyNotes](https://github.com/BURNI80/MyNotes/releases). Cuando hay una versión superior y está disponible el paquete de su plataforma, muestran **Hay una nueva actualización**. La descarga comienza al pulsar **Actualizar**. La versión instalada de Windows se reinicia al terminar. Android abre su instalador y pide confirmación.

1. En `electron-app/`, actualiza la versión con `npm version <versión> --no-git-tag-version` y ejecuta `npm run dist`. El instalador NSIS, `latest.yml` y el archivo `.blockmap` quedan en `electron-app/release/`. Usa una firma Authenticode con el mismo editor entre versiones cuando distribuyas instaladores firmados.
2. Desde la raíz, ejecuta `powershell -ExecutionPolicy Bypass -File .\android\build.ps1 -VersionCode <código>` con un código entero superior al de la última APK publicada. El script toma la versión de `electron-app/package.json` y debe utilizar la misma clave de firma que las APK anteriores.
3. En GitHub, crea una release pública estable con la etiqueta `v<versión>`, por ejemplo `v1.2.0`. Sube juntos el `MisNotas-Setup-<versión>-<arquitectura>.exe`, su `.blockmap`, el `latest.yml` generado en la misma compilación y `MisNotas.apk`. Publica la release después de adjuntar los archivos.

El instalador NSIS y la APK con el actualizador se instalan manualmente la primera vez. Las actualizaciones posteriores aparecen desde la aplicación. La edición portátil sigue disponible con `npm run dist:portable` y se actualiza manualmente.
