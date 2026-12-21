import { createPlatform } from './platform.js';

// El renderer compartido consulta window.notesApi nada más ejecutarse, así que
// este módulo se importa antes que app.js para dejar el puente preparado.
export const platform = createPlatform();
window.notesApi = platform.api;
