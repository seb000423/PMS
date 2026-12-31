// 내 PC에서 실행할 때 쓰는 서버. Vercel에서는 api/index.js와 public/이 대신한다.
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApp } from './src/app.js';

const root = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(root, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const { headers: [{ headers: SECURITY }] } = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));

export function createServer(app) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://local');
      for (const { key, value } of SECURITY) res.setHeader(key, value);
      if (url.pathname.startsWith('/api/')) {
        const has = !['GET', 'HEAD'].includes(req.method);
        const r = await app.fetch(new Request(url, { method: req.method, headers: Object.entries(req.headers).map(([k, v]) => [k, String(v)]), body: has ? Readable.toWeb(req) : undefined, duplex: 'half' }), { path: url.pathname, ip: req.socket.remoteAddress });
        res.writeHead(r.status, Object.fromEntries(r.headers));
        return res.end(Buffer.from(await r.arrayBuffer()));
      }
      const page = url.pathname === '/' ? 'index.html' : /^\/projects\/\d+$/.test(url.pathname) ? 'project.html' : /^\/\w+$/.test(url.pathname) ? `${url.pathname.slice(1)}.html` : decodeURIComponent(url.pathname);
      const file = normalize(join(PUBLIC, page));
      if (!file.startsWith(PUBLIC + sep)) throw new Error('밖의 파일');
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(data);
    } catch {
      if (!res.headersSent) res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('없는 페이지입니다.');
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
  const { DATABASE_URL: url, SETUP_CODE, HOST = '127.0.0.1', PORT = '3000' } = process.env;
  // 다른 PC에서 접속할 수 있는 상태라면 설치 코드 없이 관리자를 만들지 못하게 한다.
  const open = Boolean(url) || !['127.0.0.1', 'localhost', '::1'].includes(HOST);
  const app = await createApp({ url: url || undefined, dir: resolve(root, 'data'), setupCode: SETUP_CODE || (open ? '' : null) });
  const server = createServer(app);
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `${PORT}번 포트를 이미 쓰고 있습니다. .env의 PORT를 바꿔 주세요.` : e); process.exit(1); });
  server.listen(Number(PORT), HOST, () => console.log(`ONE PMS 실행 중: http://localhost:${PORT}`));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { server.close(); app.close().finally(() => process.exit(0)); });
}
