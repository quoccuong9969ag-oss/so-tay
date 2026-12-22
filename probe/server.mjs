// Máy chủ thử, trả header giống GitHub Pages. Chỉ dùng để chẩn đoán, sẽ xóa.
import fs from 'node:fs';
import http from 'node:http';
import zlib from 'node:zlib';
const T = { html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
http.createServer((q, r) => {
  let p = new URL(q.url, 'http://x').pathname;
  console.log(p, '|', (q.headers['user-agent'] ?? '').slice(-40));
  if (p === '/so-tay') return r.writeHead(301, { location: '/so-tay/' }).end();
  p = p.replace('/so-tay', '');
  if (p === '/') p = '/index.html';
  if (!fs.existsSync('dist' + p)) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': T[p.split('.').pop()], 'cache-control': 'max-age=600', vary: 'Accept-Encoding', 'access-control-allow-origin': '*', 'content-encoding': 'gzip' });
  r.end(zlib.gzipSync(fs.readFileSync('dist' + p)));
}).listen(4199);
