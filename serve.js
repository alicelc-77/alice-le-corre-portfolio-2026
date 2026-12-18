// Local server: previews dist/ (and the admin) at http://localhost:4321
// It also lets the admin save straight into this folder, so you can work offline.
import { createServer } from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { join, extname, normalize, dirname, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
const here = process.cwd();
const root = join(here, 'dist');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.txt': 'text/plain' };
const MAX_BODY = 400 * 1024 * 1024;

const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
const readBody = (req) => new Promise((ok, fail) => {
  const parts = []; let n = 0;
  req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { fail(new Error('Too large')); req.destroy(); } else parts.push(c); });
  req.on('end', () => ok(Buffer.concat(parts)));
  req.on('error', fail);
});
// Only files inside content/images or content/files can be written.
const safePath = (p) => {
  const full = resolve(here, String(p || ''));
  const ok = [join(here, 'content', 'images') + sep, join(here, 'content', 'files') + sep].some((d) => full.startsWith(d));
  return ok && !/[\0]/.test(p) ? full : null;
};

async function save(req, res) {
  // Only the admin page on this computer may save.
  const origin = req.headers.origin || '';
  if (origin && !/^http:\/\/(localhost|127\.0\.0\.1):4321$/.test(origin)) return json(res, 403, { error: 'Not allowed' });
  let body;
  try { body = JSON.parse((await readBody(req)).toString('utf8')); } catch (e) { return json(res, 400, { error: 'Could not read the changes: ' + e.message }); }
  try { JSON.parse(body.site); } catch { return json(res, 400, { error: 'Content is not valid JSON' }); }
  for (const f of body.files || []) {
    const full = safePath(f.path);
    if (!full) return json(res, 400, { error: 'Refused to write ' + f.path });
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, Buffer.from(f.b64, 'base64'));
  }
  await writeFile(join(here, 'content', 'site.json'), body.site);
  const b = spawnSync(process.execPath, ['build.js'], { cwd: here, encoding: 'utf8' });
  if (b.status !== 0) return json(res, 500, { error: 'Saved, but the site did not rebuild: ' + (b.stderr || b.stdout).slice(-400) });
  json(res, 200, { ok: true, files: (body.files || []).length });
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__local') return json(res, 200, { ok: true });
  if (url.pathname === '/__local/save' && req.method === 'POST') return save(req, res).catch((e) => json(res, 500, { error: e.message }));
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(root, p);
  try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); } catch {}
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body); }
  catch { res.writeHead(404, { 'content-type': 'text/html' }); res.end(await readFile(join(root, '404.html')).catch(() => 'Not found')); }
}).listen(4321, '127.0.0.1', () => console.log('Portfolio running at http://localhost:4321  (admin: http://localhost:4321/admin/)\nKeep this window open while you work. Close it to stop.'));
