'use strict';
// Statischer Server für imker-app/ (nur Node, ohne Abhängigkeiten). Port 0 = freier Port.
// Allein: node tests/browser/server.cjs [port]
const http = require('http');
const fs = require('fs');
const path = require('path');

const APP = path.resolve(process.env.IMKER_APP_DIR || path.join(__dirname, '..', '..', 'imker-app'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function serverStarten({ wurzel = APP, port = 0, host = '127.0.0.1' } = {}) {
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    let pfad;
    try {
      pfad = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    // Pi-Schnittstelle gibt es hier nicht (die Tests stellen sie per Route nach)
    if (pfad.startsWith('/api/')) {
      res.writeHead(404, { 'Content-Type': MIME['.json'] }).end('{"ok":false,"fehler":"kein Server"}');
      return;
    }
    let datei = path.join(wurzel, pfad);
    if (datei !== wurzel && !datei.startsWith(wurzel + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fs.stat(datei, (err, st) => {
      if (!err && st.isDirectory()) datei = path.join(datei, 'index.html');
      fs.readFile(datei, (err2, inhalt) => {
        if (err2) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nicht gefunden');
          return;
        }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(datei).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(req.method === 'HEAD' ? undefined : inhalt);
      });
    });
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const p = server.address().port;
      let gestoppt = null;
      resolve({
        port: p,
        url: `http://${host}:${p}/`,
        stoppen() {
          if (!gestoppt) {
            gestoppt = new Promise((fertig) => server.close(() => fertig()));
            for (const s of sockets) s.destroy();
          }
          return gestoppt;
        },
      });
    });
  });
}

module.exports = { serverStarten, MIME, APP };

if (require.main === module) {
  serverStarten({ port: Number(process.argv[2]) || 0 }).then((s) => {
    console.log(`Imker-App unter ${s.url} (Strg+C beendet)`);
    const ende = () => s.stoppen().then(() => process.exit(0));
    process.on('SIGINT', ende);
    process.on('SIGTERM', ende);
  });
}
