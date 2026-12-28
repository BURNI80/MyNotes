import '../../electron-app/renderer/styles.css';
import './mobile.css';
import { platform } from './platform-bootstrap.js';
import { initMobileUI } from './ui.js';
// Se importa de forma estática para que el service worker pueda cachear todos
// los recursos del arranque; platform-bootstrap ya dejó listo window.notesApi.
import '../../electron-app/renderer/vendor/marked.browser.js';
import '../../electron-app/renderer/markdown.js';
import '../../electron-app/renderer/updates.js';
import '../../electron-app/renderer/app.js';

let ui = null;
let app = null;

function showFatalError(error) {
  const boot = document.getElementById('m-boot');
  if (!boot) return;
  boot.classList.remove('hidden');
  boot.classList.add('m-boot-error');
  boot.replaceChildren();
  const mark = document.createElement('div');
  mark.className = 'm-boot-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = '!';
  const title = document.createElement('h1');
  title.textContent = 'No se pudo abrir Mis Notas';
  const message = document.createElement('p');
  message.textContent = error?.message || 'Ha ocurrido un error inesperado. Recarga la página para intentarlo de nuevo.';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'm-button primary';
  retry.textContent = 'Recargar';
  retry.addEventListener('click', () => window.location.reload());
  boot.append(mark, title, message, retry);
}

function registerServiceWorker() {
  // La APK ya sirve todos los recursos desde sus propios assets; no necesita
  // una caché adicional que pueda quedar desfasada tras una actualización.
  if (navigator.userAgent.includes('MisNotasAndroid')) return;
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const register = () => {
    const scopeUrl = new URL(import.meta.env.BASE_URL || './', window.location.href);
    const swUrl = new URL('sw.js', scopeUrl);
    navigator.serviceWorker.register(swUrl, { scope: scopeUrl.pathname }).catch((error) => {
      console.warn('No se pudo activar el modo sin conexión.', error);
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

async function bootstrap() {
  try {
    app = window.misNotasApp;
    ui = initMobileUI({ platform, app });
    if (window.MisNotasAndroid) {
      window.misNotasAndroidBack = () => ui.handleBack();
    }
    await platform.attachRenderer(app);
    await app.ready;
    const startResult = await platform.start();
    ui.afterStart(startResult);
    registerServiceWorker();
  } catch (error) {
    console.error('Mis Notas no pudo arrancar:', error);
    showFatalError(error);
  }
}

bootstrap();
