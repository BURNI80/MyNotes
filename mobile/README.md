# Mis Notas · móvil

Aplicación web instalable (PWA) para Android e iPhone que abre y edita el mismo
formato de cuaderno `.mynotes` que la app de escritorio. Reutiliza el editor y
el renderer de Electron, con una capa táctil propia, almacenamiento local
offline y apertura directa de archivos del dispositivo. No necesita cuentas,
registro de aplicaciones ni servidores externos.

## Qué incluye

- Inicio móvil con proyectos, buscador y tarjetas de notas.
- Editor a pantalla completa con barra táctil, búsqueda dentro de la nota con
  contador, tablas, checklists, imágenes y referencias entre notas.
- Imágenes redimensionables con ocho tiradores y visor a pantalla completa.
- Notas protegidas con contraseña (se respeta el formato del escritorio).
- Apertura de archivos `.mynotes` del dispositivo:
  - En la **APK de Android** se usa el selector nativo de documentos (SAF) y
    los cambios se guardan automáticamente en el archivo elegido.
  - En navegadores compatibles se usa File System Access API (`showOpenFilePicker`)
    y también se escribe de vuelta en el archivo enlazado.
  - En navegadores sin esa API se importa el archivo en modo lectura; los
    cambios quedan en la copia local y se pueden exportar con **Guardar copia**.
- Copia local en IndexedDB en todos los casos, para no perder cambios si el
  archivo deja de estar disponible.
- Exportación manual a `.mynotes` mediante descarga o el selector nativo de
  Android.
- Instalación como PWA y funcionamiento offline del shell de la aplicación.
- Ajustes adaptables para pantallas pequeñas, landscape y tablets.

## Requisitos

- Node.js 20 o superior.
- Para probar en el teléfono como PWA: servir la app por HTTPS (o `localhost`
  en el ordenador). Los navegadores no permiten service workers ni instalación
  PWA desde una IP HTTP normal.
- Para la APK: consulta [`android/README.md`](../android/README.md).

## Desarrollo local

```powershell
cd mobile
npm install
npm run dev
```

Abre `http://localhost:4173`. El servidor de Vite también escucha en la red
local, pero para probar desde el teléfono con todas las funciones conviene un
túnel HTTPS o un despliegue de prueba.

Compilar y previsualizar la versión de producción:

```powershell
npm run build
npm run preview
```

La compilación queda en `mobile/dist/`. No contiene ningún cuaderno ni dato
personal; los datos viven en el navegador o en los archivos que elija el
usuario.

## Abrir y guardar el cuaderno

1. Pulsa la tarjeta de archivo en la cabecera (o **Archivo** en la barra
   superior) para abrir la hoja de archivo.
2. Toca **Abrir archivo .mynotes** y elige un archivo de tu dispositivo.
3. Si ya había notas, la app pide confirmación antes de sustituirlas.
4. A partir de ese momento cada cambio se guarda primero en la copia local de
   IndexedDB y después se escribe en el archivo enlazado. El estado se muestra
   en la tarjeta de inicio y en la barra del editor.
5. **Guardar ahora** fuerza el guardado inmediato. **Abrir otro archivo**
   cambia de cuaderno guardando antes el actual. **Guardar copia .mynotes**
   exporta una copia independiente.

En Android, al abrir un archivo se solicita permiso persistente de lectura y
escritura al proveedor de documentos. Si el permiso se pierde o el archivo se
mueve, la app conserva las notas en la copia local, avisa del error y permite
volver a abrir el archivo o exportar una copia.

En Android, OneDrive se abre mediante el selector de documentos. Si el proveedor
devuelve el archivo como solo lectura o falla con `EBADF`, los cambios se
conservan en la copia local del dispositivo. La app no inicia sesión ni crea
otro archivo automáticamente.

En navegadores sin File System Access API el archivo se abre en modo lectura.
Los cambios se guardan en la copia local del dispositivo y el botón de guardado
del archivo queda desactivado; usa **Guardar copia .mynotes** para descargar el
cuaderno actualizado.

### Estados de guardado

- **Guardado**: el archivo está enlazado y actualizado.
- **Cambios pendientes / Guardando**: el renderer compartido aplica un pequeño
  retardo antes de guardar; la tarjeta lo refleja.
- **Error**: no se pudo escribir en el archivo; los cambios siguen en la copia
  local y se ofrece reabrir o exportar.
- **Sin archivo / Local**: los cambios solo viven en este dispositivo.

## Instalar en el teléfono

### Android

También hay una **APK instalable** que no depende de publicar la PWA:
`MisNotas.apk` en la raíz del proyecto. Incluye la app dentro de la APK y usa
el selector de documentos de Android para abrir y guardar `.mynotes`. Las
instrucciones completas están en [`android/README.md`](../android/README.md).

Para instalar la PWA desde el navegador:

1. Publica la app en una URL HTTPS.
2. Abre la URL en Chrome.
3. Menú → **Instalar aplicación** o **Añadir a pantalla de inicio**.

### iPhone / iPad

1. Publica la app en una URL HTTPS.
2. Abre la URL en Safari.
3. Compartir → **Añadir a pantalla de inicio**.

En iOS la instalación y el modo offline requieren HTTPS. La app muestra una
ayuda con este paso cuando detecta Safari en iOS. iOS no ofrece escritura
directa sobre archivos desde el navegador: los cambios quedan en la copia local
y se exportan con **Guardar copia .mynotes**.

## Publicación

Cualquier hosting estático con HTTPS sirve: Azure Static Web Apps, Cloudflare
Pages, Netlify, Vercel, GitHub Pages, etc. Sube el contenido de `mobile/dist/`.

Si se publica en un subdirectorio, Vite usa rutas relativas (`base: './'`), así
que la app y el manifiesto siguen funcionando. No hace falta registrar ninguna
URI de redirección.

No publiques la app ni sustituyas cuadernos reales sin haber hecho antes una
copia de seguridad de los archivos.

## Tests

```powershell
cd mobile
npm test
```

Los tests unitarios cubren normalización/serialización/merge del `.mynotes` y
la plataforma de archivos local: restauración del archivo de Android, cambios
locales pendientes, errores de lectura/escritura, apertura de otro archivo con
guardado previo y cancelación del selector. No realizan ninguna petición de red
ni acceden a cuadernos reales.

## Estructura

```
mobile/
  index.html                 Shell de la PWA y CSP
  vite.config.js             Inyección del marcado compartido de Electron
  public/
    manifest.webmanifest     Manifiesto instalable
    sw.js                    Cache del shell y modo offline
    icons/                   Iconos PNG
  src/
    main.js                  Arranque de la PWA y botón Atrás de Android
    platform-bootstrap.js    Puente notesApi antes del renderer compartido
    platform.js              Archivo local, copia IndexedDB y exportación
    book.js                  Normalización, parseo y merge del .mynotes
    storage.js               IndexedDB con fallback
    config.js                Nombre y valores por defecto
    ui.js                    Chrome móvil, hoja de archivo y confirmaciones
    mobile.css               Capa visual táctil y responsive
  tests/                     Tests unitarios con node:test
  scripts/generate-icons.ps1 Generación de iconos en Windows
```

El editor, los diálogos y el formato del cuaderno se comparten con
`electron-app/renderer/`. La app móvil no duplica la lógica de edición.

## Privacidad y límites

- No hay inicio de sesión, tokens ni telemetría. La app no habla con servicios
  externos para abrir o guardar el cuaderno.
- La copia local vive en IndexedDB. Borrar los datos del sitio borra esa copia
  local, pero no el archivo `.mynotes` elegido por el usuario.
- En Android, la app solo accede al documento que el usuario selecciona en el
  selector del sistema; no pide permisos amplios de almacenamiento.
- Las pruebas de la APK en un dispositivo físico dependen de tener un Android
  disponible; el proyecto verifica compilación, firma, alineación y tests
  unitarios, no la ejecución en un teléfono concreto.
