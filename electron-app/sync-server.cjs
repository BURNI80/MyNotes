const http = require('node:http');
const os = require('node:os');

const DEFAULT_PORT = 53683;
const MAX_BODY_BYTES = 64 * 1024 * 1024;

function jsonResponse(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-MisNotas-Code',
    'Access-Control-Max-Age': '86400'
  });
  response.end(body);
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('El cuaderno es demasiado grande para sincronizarlo.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('La petición de sincronización no es válida.'));
      }
    });
    request.on('error', reject);
  });
}

function getLanAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (!addresses.includes(entry.address)) addresses.push(entry.address);
    }
  }
  const rank = (address) => {
    if (address.startsWith('192.168.')) return 0;
    if (address.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 2;
    return 3;
  };
  return addresses.sort((left, right) => rank(left) - rank(right));
}

class SyncServer {
  constructor({ hub, host = '0.0.0.0', port = DEFAULT_PORT, maxPortTries = 10 } = {}) {
    this.hub = hub;
    this.host = host;
    this.requestedPort = port;
    this.maxPortTries = maxPortTries;
    this.port = null;
    this.server = null;
    this.error = '';
    this.running = false;
  }

  async start() {
    await this.hub?.ready;
    for (let offset = 0; offset < this.maxPortTries; offset += 1) {
      const port = this.requestedPort + offset;
      const server = http.createServer((request, response) => {
        this.handle(request, response).catch((error) => {
          if (!response.headersSent) jsonResponse(response, 500, { ok: false, error: error?.message || 'Error interno.' });
          else response.end();
        });
      });
      try {
        await new Promise((resolve, reject) => {
          const onError = (error) => {
            server.removeListener('listening', onListening);
            reject(error);
          };
          const onListening = () => {
            server.removeListener('error', onError);
            resolve();
          };
          server.once('error', onError);
          server.once('listening', onListening);
          server.listen(port, this.host);
        });
        this.server = server;
        this.port = server.address()?.port || port;
        this.running = true;
        this.error = '';
        return this.getInfo();
      } catch (error) {
        try { server.close(); } catch { /* nada que cerrar */ }
        if (error?.code !== 'EADDRINUSE' && error?.code !== 'EACCES') {
          this.error = error?.message || 'No se pudo iniciar el servidor de sincronización.';
          break;
        }
      }
    }
    this.running = false;
    this.error ||= 'No se encontró un puerto libre para sincronizar.';
    return this.getInfo();
  }

  async stop() {
    await this.hub?.flush();
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    this.running = false;
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  getInfo() {
    return {
      ok: this.running,
      running: this.running,
      host: this.host,
      port: this.port || this.requestedPort,
      addresses: getLanAddresses(),
      deviceName: os.hostname(),
      code: this.hub?.state?.code || '',
      error: this.error,
      updatedAt: this.hub?.state?.updatedAt || null
    };
  }

  async handle(request, response) {
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-MisNotas-Code',
        'Access-Control-Max-Age': '86400'
      });
      response.end();
      return;
    }

    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname === '/api/ping' && request.method === 'GET') {
      const code = url.searchParams.get('code') || request.headers['x-misnotas-code'];
      if (!this.hub.codeMatches(code)) {
        jsonResponse(response, 401, { ok: false, error: 'El código de sincronización no es correcto.' });
        return;
      }
      jsonResponse(response, 200, {
        ok: true,
        app: 'Mis Notas',
        version: 1,
        deviceName: os.hostname(),
        updatedAt: this.hub.state.updatedAt
      });
      return;
    }

    if (url.pathname === '/api/sync' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const code = body.code || request.headers['x-misnotas-code'] || url.searchParams.get('code');
      if (!this.hub.codeMatches(code)) {
        jsonResponse(response, 401, { ok: false, error: 'El código de sincronización no es correcto.' });
        return;
      }
      const result = await this.hub.syncFromMobile({ book: body.book, base: body.base });
      jsonResponse(response, 200, { ok: true, ...result, deviceName: os.hostname() });
      return;
    }

    jsonResponse(response, 404, { ok: false, error: 'Ruta no encontrada.' });
  }
}

function createSyncServer(options) {
  return new SyncServer(options);
}

module.exports = { SyncServer, createSyncServer, getLanAddresses, DEFAULT_PORT };
