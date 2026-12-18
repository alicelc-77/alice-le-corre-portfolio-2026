// Builds the static site into ./dist from ./content/site.json.
// Usage: node build.js [--explicit-index]
// No dependencies: runs on any host with Node 18+.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderHome, renderCase, renderAbout, renderLegal, renderNotFound, renderCompany, companyPages, companySlug, published } from './src/render.js';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'dist');
const explicitIndex = process.argv.includes('--explicit-index');
// Read image sizes so pages get width/height attributes (no layout shift).
function imageSize(file) {
  try {
    const b = readFileSync(file);
    if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const t = b.toString('ascii', 12, 16);
      if (t === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
      if (t === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      if (t === 'VP8L') { const n = b.readUInt32LE(21); return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) }; }
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
        i += 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch {}
  return null;
}
const dimsCache = {};
const dims = (p) => (/^https?:|^data:/.test(p) ? null : (dimsCache[p] ??= imageSize(join(here, p))));

const data = JSON.parse(readFileSync(join(here, 'content/site.json'), 'utf8'));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const write = (path, html) => {
  const file = join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
};

// Assets, content and admin
for (const f of ['styles.css', 'site.js', 'fonts.css', 'favicon.svg', 'render.js']) cpSync(join(here, 'src', f), join(out, 'assets', f));
cpSync(join(here, 'src/fonts'), join(out, 'assets/fonts'), { recursive: true });
cpSync(join(here, 'content'), join(out, 'content'), { recursive: true });
cpSync(join(here, 'admin'), join(out, 'admin'), { recursive: true });

// Pages
const sizeOf = (p) => { try { return statSync(join(here, p)).size; } catch { return 0; } };
const o = (root) => ({ root, explicitIndex, dims, size: sizeOf });
write('index.html', renderHome(data, o('./')));
write('about/index.html', renderAbout(data, o('../')));
write('imprint/index.html', renderLegal(data, 'imprint', o('../')));
write('privacy/index.html', renderLegal(data, 'privacy', o('../')));
write('404.html', renderNotFound(data, { root: '/' }));
const cases = published(data);
for (const cs of cases) write(`work/${cs.slug}/index.html`, renderCase(data, cs, o('../../')));

for (const co of companyPages(data)) write(`company/${companySlug(co)}/index.html`, renderCompany(data, co, o('../../')));
write('robots.txt', 'User-agent: *\nDisallow: /admin/\n');
console.log(`Built ${4 + cases.length} pages into dist/`);
