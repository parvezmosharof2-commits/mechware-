// Public gate for the temporary Cloudflare link to the local MECHWARE website (scripts/go-live.ps1 starts it; port 3100 -> tunnel).
//  - GET/HEAD /api/v1/storefront/**  -> the local API (localhost:5000): public, read-only data (company profile photos, videos, catalog)
//  - any other /api/v1/**            -> 404 (sign-in, accounts, admin, orders are NOT reachable from the internet)
//  - everything else                 -> the website (localhost:3000), including its WebSocket (dev reload)
import http from 'node:http';
import net from 'node:net';

const PORT = 3100, WEB = { host: '127.0.0.1', port: 3000 }, API = { host: '127.0.0.1', port: 5000 };

function pick(req) {
  const path = (req.url || '/').split('?')[0];
  if (path.startsWith('/api/v1/')) {
    // read-only public data; the cart only for the header's empty-cart count (cookies are stripped, so never a real cart)
    if ((req.method === 'GET' || req.method === 'HEAD') && (path.startsWith('/api/v1/storefront/') || path === '/api/v1/cart')) return API;
    return null;
  }
  return WEB;
}

const server = http.createServer((req, res) => {
  const target = pick(req);
  if (!target) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"error":"not_found","detail":"Not available on the public preview"}');
    return;
  }
  const headers = { ...req.headers };
  if (target === API) {
    headers.host = `${API.host}:${API.port}`;
    delete headers.cookie;           // nothing of a visitor's cookies reaches the API
    delete headers.authorization;
  }
  const up = http.request({ ...target, method: req.method, path: req.url, headers }, (r) => {
    const out = { ...r.headers };
    // Cloudflare rewrites e-mail addresses in HTML and injects a script (email obfuscation), which breaks React hydration and
    // the CSP. no-transform tells it to pass the page through untouched.
    if (target === WEB) out['cache-control'] = [r.headers['cache-control'], 'no-transform'].filter(Boolean).join(', ');
    res.writeHead(r.statusCode || 502, out);
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(up);
});

// WebSockets (Next dev reload) go to the website only.
server.on('upgrade', (req, socket, head) => {
  if (pick(req) !== WEB) { socket.destroy(); return; }
  const up = net.connect(WEB.port, WEB.host, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
    if (head?.length) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});

server.listen(PORT, '127.0.0.1', () => console.log(`public gate on http://127.0.0.1:${PORT}`));
