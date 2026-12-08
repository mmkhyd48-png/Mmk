import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url)).replace(/\/$/, '');
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

export function preview(api, port = 3000, host = '127.0.0.1') {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (path.startsWith('/api/') || (path.startsWith('/catalogues/') && path.endsWith('.pdf'))) {
        if (!api) { res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"error":"Browser preview is offline."}'); return; }
        const bodies = [];
        for await (const chunk of req) bodies.push(chunk);
        const request = new Request('http://localhost:' + server.address().port + req.url, {
          method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(bodies),
        });
        const response = await api(request);
        for (const [key, value] of response.headers) {
          if (key !== 'set-cookie') res.setHeader(key, value);
        }
        if (response.headers.has('Set-Cookie')) res.setHeader('Set-Cookie', response.headers.getSetCookie());
        res.writeHead(response.status).end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      const suffix = extname(path);
      const target = suffix ? resolve(dist, '.' + path) : resolve(dist, 'index.html');
      if (!target.startsWith(dist + sep)) { res.writeHead(404).end(); return; }
      const bytes = await readFile(target);
      res.writeHead(200, { 'Content-Type': mime[extname(target)] || 'application/octet-stream' }).end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => done(server));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await preview(undefined, Number(process.env.PORT || 3000), process.env.MMK_PREVIEW_HOST || '127.0.0.1');
  console.log('MMK mobile preview at http://127.0.0.1:' + server.address().port + '/');
}
