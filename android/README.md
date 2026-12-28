# Mis Notas · APK para Android

La APK incluye la app completa dentro de sus assets y la sirve desde un servidor
local en `http://127.0.0.1:53682`. No necesita hosting ni conexión permanente.
El cuaderno se elige en el propio dispositivo con el selector de documentos de
Android y se guarda directamente en ese archivo `.mynotes`, con una copia local
en IndexedDB como red de seguridad. En el móvil el archivo se abre en modo
lectura cuando el proveedor cloud no permite escritura.

## Instalar

La APK firmada está en la raíz del proyecto:

```text
MisNotas.apk
```

- Cópiala al teléfono y ábrela para instalarla (Android pedirá permitir
  instalaciones desde esa app o gestor de archivos).
- O instálala por USB con depuración USB activada:

```powershell
C:\Android\platform-tools\adb.exe install -r MisNotas.apk
```

Requiere Android 7.0 (API 24) o superior.

## Abrir y guardar archivos

- **Abrir archivo .mynotes**: usa `ACTION_OPEN_DOCUMENT` con permiso persistente
  de lectura y escritura. El archivo puede estar en Descargas, Documentos,
  almacenamiento interno, Google Drive u otro proveedor de documentos instalado.
- **Guardado automático**: cada cambio se guarda primero en la copia local y
  después se escribe en el mismo URI del archivo elegido cuando el proveedor
  declara soporte de escritura.
- **OneDrive**: puede abrirse para leerlo, pero algunas versiones del proveedor
  rechazan la escritura directa y devuelven `EBADF`. En ese caso la aplicación
  conserva las ediciones localmente y no inicia sesión, borra ni crea archivos.
- **Abrir otro archivo**: antes de cambiar de cuaderno guarda los cambios del
  archivo actual. Si el archivo anterior ya no está disponible, conserva las
  notas en la copia local.
- **Guardar copia .mynotes**: usa `ACTION_CREATE_DOCUMENT` para exportar una
  copia independiente donde elija el usuario.
- **Permisos**: si el proveedor revoca el acceso o el archivo se mueve, la app
  avisa del error y mantiene los cambios en la copia local. No se piden
  permisos amplios de almacenamiento.
- **Botón Atrás**: cierra primero confirmaciones, la hoja de archivo, diálogos,
  la nota abierta o sale de la app.

El puente nativo expuesto al WebView es `window.MisNotasAndroid`:

- `openTextFile()`: abre el selector y devuelve el resultado de forma asíncrona
  mediante `window.misNotasAndroidFileResult({ ok, uri, name, text, writable })`
  o `{ ok: false, cancelled: true }`.
- `readTextFile(uri)`: lee el documento y devuelve un JSON con el mismo formato.
- `writeTextFile(uri, text)`: escribe el contenido UTF-8 en el documento y
  devuelve `{ ok: true }` o `{ ok: false, error }`.
- `saveTextFile(name, content)`: abre el selector para guardar una copia.

## Compilar de nuevo

Requisitos: Node.js, JDK 17, Android SDK con `platforms;android-35` y
`build-tools;35.0.0` (en `ANDROID_HOME` o `C:\Android`).

```powershell
powershell -ExecutionPolicy Bypass -File .\android\build.ps1 -VersionCode 4
```

El script:

- vuelve a compilar los recursos web y toma la versión de `electron-app/package.json`,
- copia `mobile/dist-android/` a los assets de la APK,
- compila recursos y Java con las herramientas del SDK,
- añade `classes.dex` y los assets con rutas ZIP válidas,
- alinea y firma la APK,
- genera `android/MisNotas.apk` y una copia en `MisNotas.apk`.

### Firma y actualizaciones

Para cada publicación incrementa `-VersionCode` y la versión de `electron-app/package.json`. Publica `MisNotas.apk` en la release estable correspondiente. Después de descargar una actualización desde la app, confirma la instalación en Android. Si Android abre los ajustes de instalación, habilita el permiso para Mis Notas, vuelve a la app y pulsa **Actualizar** de nuevo.

La primera compilación crea una clave local en
`android/keystore/misnotas-release.jks` y sus credenciales en
`android/keystore/keystore.properties`. Conserva ambos archivos: las
actualizaciones deben firmarse con la misma clave para instalarse encima sin
desinstalar ni perder los datos locales.

La clave no se sube al repositorio (está en `.gitignore`). Si se pierde, habrá
que desinstalar la app antes de instalar una compilación nueva.

## Notas de funcionamiento

- La app sirve sus propios archivos en `127.0.0.1`; el tráfico cleartext solo
  está permitido para loopback en `network_security_config.xml`.
- Los enlaces externos `http`, `https`, `mailto` o `tel` se abren en el
  navegador o app del sistema. No hay esquema de redirección OAuth.
- La APK no está publicada en Play Store ni en ningún servidor externo.
