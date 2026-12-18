// Shared templates. Used by build.js (Node) to generate the static site
// and by the admin (browser) for the live preview. No dependencies.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const safeHref = (u) => (/^(https?:|mailto:|tel:|#|\/|\.\.?\/|[\w-]+\/?)/i.test(u) && !/^javascript:/i.test(u) ? u : '#');

function inline(s) {
  return esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
      const ext = /^https?:/i.test(u);
      return `<a href="${esc(safeHref(u))}"${ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
}

// Tiny markdown: paragraphs, "- " lists, **bold**, *italic*, [links](url), single line breaks.
export function md(text) {
  if (!text) return '';
  return String(text)
    .replace(/\r/g, '')
    .split(/\n{2,}/)
    .map((chunk) => {
      const lines = chunk.split('\n');
      if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
        return '<ul>' + lines.map((l) => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('') + '</ul>';
      }
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    })
    .join('\n');
}

const year = () => new Date().getFullYear();

// Square icon links, in the style of the cover's contact icons.
const GLYPHS = { linkedin: 'in', behance: 'Bē', dribbble: 'Dr', instagram: 'Ig', github: 'Gh', medium: 'M', substack: 'S', x: 'X', twitter: 'X' };
const PIN_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/></svg>';
const CV_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 3h7l4 4v14H7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 3v4h4M9.5 12h6M9.5 15.5h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
// Logo: two eyes on a dark circle; site.js moves the pupils towards the pointer.
// data-mx / data-my / data-md: how far a pupil travels sideways, up and down (down goes further,
// so the pupil presses flat against the lower lid).
const EYE = (id, cx, px) => `<clipPath id="${id}"><ellipse cx="${cx}" cy="20" rx="12.07" ry="6.31"/></clipPath><ellipse cx="${cx}" cy="20" rx="12.07" ry="6.31" fill="#fff"/><g clip-path="url(#${id})"><ellipse class="pupil" data-cx="${cx}" data-cy="20.11" data-mx="7.5" data-my="3" data-md="5.4" cx="${px}" cy="20.11" rx="4.13" ry="4.59" fill="#000"/></g>`;
const EYES = `<svg class="eyes" width="61" height="56" viewBox="0 0 61 56" fill="none" aria-hidden="true" focusable="false"><circle cx="28" cy="28" r="28" fill="#1B1215"/>${EYE('eye-l', 22.07, 29.97)}${EYE('eye-r', 48.93, 56.83)}</svg>`;

function iconLinks(data, h, { email = true, cv = true } = {}) {
  const s = data.settings || {};
  const items = [];
  if (email && s.email) items.push(`<a class="icon-link" href="mailto:${esc(s.email)}" title="Email"><span class="glyph" aria-hidden="true">@</span><span class="sr">Email ${esc(s.email)}</span></a>`);
  (s.links || []).filter((l) => l.url).forEach((l) => {
    const g = GLYPHS[String(l.label || '').toLowerCase().trim()] || esc(String(l.label || '?').slice(0, 2));
    items.push(`<a class="icon-link" href="${esc(safeHref(l.url))}" target="_blank" rel="noopener" title="${esc(l.label)}"><span class="glyph" aria-hidden="true">${g}</span><span class="sr">${esc(l.label)}</span></a>`);
  });
  const cvDoc = cv && docs(data).find((d) => /^(cv|resume|lebenslauf)/i.test(d.label || ''));
  if (cvDoc) items.push(`<a class="icon-link" href="${esc(h.src(cvDoc.file))}" target="_blank" rel="noopener" title="CV (PDF)">${CV_ICON}<span class="sr">CV (PDF)</span></a>`);
  return `<div class="icon-links">${items.join('')}</div>`;
}

const docs = (data) => (data.documents || []).filter((d) => d.file);
const fileName = (d, s) => {
  const ext = (String(d.file).split('?')[0].split('.').pop() || 'pdf').toLowerCase();
  return `${String(s?.name || '').replace(/\s+/g, '-')}-${String(d.label || 'File').replace(/\s+/g, '-')}.${ext}`.replace(/^-/, '');
};
const fmtSize = (b) => (b ? (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB') : '');

// CV / portfolio blocks: a page preview you can open, plus open and download links.
function documents(data, h) {
  const list = docs(data);
  if (!list.length) return '';
  return `<div class="docs">
    ${list.map((d) => {
      const href = esc(h.src(d.file));
      const ext = (String(d.file).split('.').pop() || '').toUpperCase().slice(0, 4);
      const meta = [ext, fmtSize(h.size?.(d.file)), d.updated && 'Updated ' + d.updated].filter(Boolean).join(' · ');
      return `<div class="doc">
      <a class="doc-thumb${d.thumb ? '' : ' is-empty'}" href="${href}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${d.thumb ? img(h, d.thumb, '') : `<span>${esc(ext)}</span>`}</a>
      <div class="doc-info">
        <p class="doc-label">${esc(d.label)}</p>
        <p class="doc-meta">${esc(meta)}</p>
        <p class="doc-actions"><a href="${href}" target="_blank" rel="noopener">Open <span aria-hidden="true">↗</span><span class="sr"> ${esc(d.label)}</span></a><a href="${href}" download="${esc(fileName(d, data.settings))}">Download<span class="sr"> ${esc(d.label)}</span></a></p>
      </div>
    </div>`;
    }).join('\n    ')}
  </div>`;
}

const STATUS = { 'In progress': 'is-progress', Shipped: 'is-shipped', Idea: 'is-idea', Paused: 'is-paused' };
const domain = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
function workingOn(data, h) {
  const w = data.home?.workingOn;
  const items = (w?.items || []).filter((x) => x.title);
  if (!w?.show || !items.length) return '';
  return `<section class="wrap working" id="working-on" aria-labelledby="working-title">
  <div class="section-head">
    <h2 id="working-title">${esc(w.title || 'Working on')}</h2>
  </div>
  <div class="wo-grid">
    ${items.map((x) => {
      const url = x.link ? (/^https?:/i.test(x.link) ? x.link : 'https://' + x.link) : '';
      const page = x.page && published(data).some((c) => c.slug === x.page) ? h.link('work/' + x.page + '/') : '';
      const pct = Math.max(0, Math.min(100, +x.progress || 0));
      const tag = page || url ? 'a' : 'div';
      const attrs = page ? ` href="${esc(page)}"` : url ? ` href="${esc(safeHref(url))}" target="_blank" rel="noopener"` : '';
      return `<${tag} class="wo"${attrs}>
      <div class="wo-media">${x.cover ? img(h, x.cover, x.coverAlt || x.title) : ''}</div>
      <div class="wo-head"><span class="wo-title">${esc(x.title)}</span><span class="wo-status ${STATUS[x.status] || ''}">${esc(x.status || '')}</span></div>
      ${x.note ? `<p class="wo-note">${esc(x.note)}</p>` : ''}
      <div class="wo-foot">
        <span class="wo-bar" role="img" aria-label="${pct}% done"><i style="width:${pct}%"></i></span>
        <span class="wo-pct">${page ? 'View project →' : url ? esc(domain(url)) + ' ↗' : pct + '%'}</span>
      </div>
    </${tag}>`;
    }).join('\n    ')}
  </div>
</section>`;
}

// opts: { root: './' | '../' | '../../', resolve?: (path) => url, explicitIndex?: bool, preview?: bool }
function helpers(opts) {
  const root = opts.root ?? './';
  const src = (p) => {
    if (!p) return '';
    if (opts.resolve) { const r = opts.resolve(p); if (r) return r; }
    if (/^(https?:|data:|blob:|\/)/.test(p)) return p;
    return root + p;
  };
  const link = (path) => {
    // path like '' (home), 'about/', 'work/slug/'
    const p = root + path;
    if (opts.explicitIndex) return (p.endsWith('/') ? p : p + '/') + 'index.html';
    return p === './' ? './' : p;
  };
  return { root, src, link, dims: opts.dims, size: opts.size };
}

export const isVideo = (p) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(String(p || ''));
function img(h, path, alt, { cls = '', eager = false, sizes = '' } = {}) {
  if (!path) return '';
  // Videos play silently on a loop, like a moving image; site.js pauses them off-screen.
  if (isVideo(path)) return `<video${cls ? ` class="${cls}"` : ''} src="${esc(h.src(path))}" muted loop playsinline autoplay preload="metadata"${alt ? ` aria-label="${esc(alt)}"` : ' aria-hidden="true"'}></video>`;
  const d = h.dims?.(path);
  return `<img${cls ? ` class="${cls}"` : ''} src="${esc(h.src(path))}" alt="${esc(alt || '')}"${d ? ` width="${d.w}" height="${d.h}"` : ''}${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"${sizes ? ` sizes="${sizes}"` : ''}>`;
}

function layout(data, opts, { title, description, active, body, image, hero }) {
  const h = helpers(opts);
  const s = data.settings || {};
  const fullTitle = title ? `${title} — ${s.name}` : s.siteTitle || s.name;
  const nav = [
    ['Work', h.link('') + '#work', 'work'],
    ['About', h.link('about/'), 'about'],
    ['Contact', '#contact', 'contact'],
  ];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description || s.metaDescription || '')}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description || s.metaDescription || '')}">
<meta property="og:type" content="website">
${image ? `<meta property="og:image" content="${esc(h.src(image))}">` : ''}
<meta name="theme-color" content="#F6F4EF">
<link rel="icon" href="${h.root}assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="${h.root}assets/fonts/plus-jakarta-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${h.root}assets/fonts.css">
<link rel="stylesheet" href="${h.root}assets/styles.css">
</head>
<body${hero ? ' class="has-hero"' : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="wordmark eyes-mark" href="${h.link('')}" aria-label="${esc(s.name)}, home">${EYES}</a>
    <nav class="nav" aria-label="Main">
      ${nav.map(([l, href, k]) => `<a href="${href}"${active === k ? ' aria-current="page"' : ''}>${l}</a>`).join('\n      ')}
    </nav>
  </div>
</header>
<main id="main">
${body}
</main>
${footer(data, h)}
${opts.preview ? '' : `<script src="${h.root}assets/site.js" defer></script>`}
</body>
</html>`;
}

function footer(data, h) {
  const s = data.settings || {};
  return `<footer class="site-footer" id="contact">
  <div class="wrap footer-grid">
    <div>
      <p class="footer-kicker">Contact</p>
      <p class="footer-title">${esc(s.contactText || 'Let’s work together.')}</p>
    </div>
    <div class="footer-actions">
      ${s.email ? `<a class="footer-mail" href="mailto:${esc(s.email)}">${esc(s.email)} <span aria-hidden="true">↗</span></a>` : ''}
      ${iconLinks(data, h, { email: false, cv: false })}
    </div>
  </div>
  <div class="wrap footer-bottom">
    <span>© ${year()} ${esc(s.name)}</span>
    <span class="footer-legal"><a href="${h.link('imprint/')}">Imprint</a><a href="${h.link('privacy/')}">Privacy</a></span>
  </div>
</footer>`;
}

export const published = (data) => (data.caseStudies || []).filter((c) => c.published !== false && c.slug);

function card(c, h, i) {
  return `<a class="card" href="${h.link('work/' + c.slug + '/')}" data-tags="${esc([...(c.tags || []), c.company && 'co:' + c.company].filter(Boolean).join('|'))}">
      <div class="card-media">${img(h, c.cover, c.coverAlt || c.title, { eager: i < 2 })}</div>
      <div class="card-meta">
        <span class="card-title">${esc(c.title)}</span>
        <span class="card-tags">${esc([c.year, ...(c.tags || []).slice(0, 2)].filter(Boolean).join(' · '))}</span>
      </div>
      <p class="card-sub">${esc(c.subtitle || '')}</p>
    </a>`;
}

export const companySlug = (co) => co.slug || String(co.name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const companyPages = (data) => (data.companies || []).filter((c) => c.name && c.show !== false);
const companyFor = (data, name) => companyPages(data).find((c) => c.name === name);

export function renderHome(data, opts = {}) {
  const h = helpers(opts);
  const s = data.settings || {};
  const home = data.home || {};
  const cases = published(data).filter((c) => c.listed !== false);
  // Filters: tags shared by at least two case studies, but not by all of them
  const count = {};
  cases.forEach((c) => [...new Set(c.tags || [])].forEach((t) => (count[t] = (count[t] || 0) + 1)));
  const tags = Object.keys(count).filter((t) => count[t] >= 2 && count[t] < cases.length);
  // Case studies grouped by company, in order of first appearance. A company with an intro
  // in data.companies gets a chapter header built from it.
  const groups = [];
  cases.forEach((c) => {
    const key = c.company || '';
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, items: [], co: (data.companies || []).find((x) => x.name && x.name === key) }));
    g.items.push(c);
  });
  const companies = groups.map((g) => g.key).filter(Boolean);
  const t = data.testimonial;
  const hero = home.hero?.show ? home.hero : null;
  const handle = (u) => String(u).replace(/\/+$/, '').split('/').pop();
  const linkUrl = (name) => (s.links || []).find((l) => String(l.label).toLowerCase() === name)?.url;
  const body = `
${hero ? `<section class="hero" aria-label="Intro">
  ${hero.word ? `<img class="hero-word" src="${esc(h.src(hero.word))}" alt="" fetchpriority="high" decoding="async">` : ''}
  <div class="hero-frame">
    <div class="hero-id">
      <h1><span class="sr">${esc(s.name)}, </span><span class="hero-title">${esc(hero.title || s.role || '')}</span><span class="hero-eyes">${EYES}</span></h1>
    </div>
    <ul class="hero-contacts">
      ${s.location ? `<li class="hc-loc"><span class="hc-ic" aria-hidden="true">${PIN_ICON}</span><span>${esc(s.location)}</span></li>` : ''}
      ${s.email ? `<li><span class="hc-ic" aria-hidden="true">@</span><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></li>` : ''}
      ${linkUrl('behance') ? `<li><span class="hc-ic" aria-hidden="true">Bē</span><a href="${esc(safeHref(linkUrl('behance')))}" target="_blank" rel="noopener">@${esc(handle(linkUrl('behance')))}<span class="sr"> on Behance</span></a></li>` : ''}
      ${linkUrl('linkedin') ? `<li><span class="hc-ic" aria-hidden="true">in</span><a href="${esc(safeHref(linkUrl('linkedin')))}" target="_blank" rel="noopener">${esc(s.name)}<span class="sr"> on LinkedIn</span></a></li>` : ''}
    </ul>
    <a class="hero-cta" href="#intro"><span>${esc(hero.cta || 'View my work')}</span></a>
    ${hero.year ? `<p class="hero-year">${esc(hero.year)}</p>` : ''}
  </div>
</section>` : ''}
<section class="wrap intro${hero ? ' after-hero' : ''}" id="intro">
  ${hero ? '' : `<h1 class="intro-name">${esc(s.name)}</h1>
  <p class="intro-role">${esc(s.role || '')}${s.location ? ` · ${esc(s.location)}` : ''}</p>`}
  <p class="statement"><span class="statement-lead">${esc(home.lead || '')}</span> <span class="statement-rest">${esc(home.rest || '')}</span></p>
  ${hero ? '' : iconLinks(data, h)}
  <div class="intro-foot">
    ${s.availability?.show ? `<p class="availability"><span class="dot" aria-hidden="true"></span>${esc(s.availability.text)}</p>` : ''}
    ${(s.previously || []).length ? `<p class="previously"><span>Previously at</span> ${s.previously.map((p) => (typeof p === 'string' ? { name: p } : p)).filter((p) => p.name).map((p) => {
      const co = companyFor(data, p.name);
      if (co) return `<a href="${h.link('company/' + companySlug(co) + '/')}">${esc(p.name)}<span aria-hidden="true">→</span></a>`;
      return p.url ? `<a href="${esc(safeHref(p.url))}" target="_blank" rel="noopener">${esc(p.name)}<span aria-hidden="true">↗</span></a>` : `<b>${esc(p.name)}</b>`;
    }).join('')}</p>` : ''}
  </div>
</section>

<section class="wrap work" id="work" aria-labelledby="work-title">
  <div class="work-head">
    <h2 id="work-title" class="sr">${esc(home.workTitle || 'Work')}</h2>
    ${tags.length || companies.length ? `<div class="filters" role="group" aria-label="Filter case studies">
      <button type="button" class="filter" aria-pressed="true" data-filter="">All</button>
      ${companies.map((co) => `<button type="button" class="filter" aria-pressed="false" data-filter="co:${esc(co)}">${esc(co)}</button>`).join('\n      ')}
      ${companies.length && tags.length ? '<span class="filter-sep" aria-hidden="true"></span>' : ''}
      ${tags.map((tg) => `<button type="button" class="filter" aria-pressed="false" data-filter="${esc(tg)}">${esc(tg)}</button>`).join('\n      ')}
    </div>` : ''}
  </div>
  <div class="grid">
    ${cases.map((c, i) => card(c, h, i)).join('\n    ')}
  </div>
  ${cases.length ? '' : '<p class="empty">Case studies coming soon.</p>'}
</section>
${workingOn(data, h)}

${t?.show && t.text ? `
<section class="wrap testimonial">
  <blockquote>
    <p>“${esc(t.text)}”</p>
    <footer><b>${esc(t.author)}</b><span>${esc(t.role)}</span></footer>
  </blockquote>
</section>` : ''}
${docs(data).length ? `<section class="wrap docs-section" aria-labelledby="docs-title">
  <div class="section-head"><h2 id="docs-title">CV &amp; portfolio</h2></div>
  ${documents(data, h)}
</section>` : ''}`;
  return layout(data, opts, { body, active: 'work', image: cases[0]?.cover, hero: !!hero });
}

function block(b, h) {
  switch (b.type) {
    case 'text':
      if (!String(b.body || '').trim()) return '';
      return `<section class="b b-text${b.highlight ? ' b-highlight' : ''}">
    ${b.heading ? `<h2>${esc(b.heading)}</h2>` : '<span></span>'}
    <div class="prose">${md(b.body)}</div>
  </section>`;
    case 'gallery': {
      const items = (b.items || []).filter((x) => x.src);
      if (!items.length) return '';
      return `<section class="b b-gallery${b.layout === 'masonry' ? ' is-masonry' : ''}">
    ${b.title ? `<h2 class="label">${esc(b.title)}</h2>` : ''}
    <div class="gal" data-gallery>
      ${items.map((x, i) => `<button type="button" class="gal-item${x.wide ? ' is-wide' : ''}" data-i="${i}" data-src="${esc(h.src(x.src))}" data-type="${isVideo(x.src) ? 'video' : 'image'}" data-caption="${esc(x.caption || '')}" aria-label="${esc('Open ' + (x.alt || x.caption || 'item ' + (i + 1)))}">${img(h, x.src, x.alt)}${isVideo(x.src) ? '<span class="gal-play" aria-hidden="true">▶</span>' : ''}</button>`).join('\n      ')}
    </div>
    ${b.caption ? `<p class="b-caption">${esc(b.caption)}</p>` : ''}
  </section>`;
    }
    case 'image':
      if (!b.src) return '';
      return `<figure class="b b-image${b.size === 'contained' ? ' is-contained' : ''}">
    ${img(h, b.src, b.alt)}
    ${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}
  </figure>`;
    case 'images': {
      const items = (b.items || []).filter((x) => x.src);
      if (!items.length) return '';
      return `<figure class="b b-images" style="--cols:${Math.min(items.length, 3)}">
    ${items.map((x) => `<div>${img(h, x.src, x.alt)}</div>`).join('\n    ')}
    ${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}
  </figure>`;
    }
    case 'quote':
      if (!String(b.text || '').trim()) return '';
      return `<blockquote class="b b-quote">
    <p>“${esc(b.text)}”</p>
    ${b.author ? `<footer><b>${esc(b.author)}</b>${b.role ? `<span>${esc(b.role)}</span>` : ''}</footer>` : ''}
  </blockquote>`;
    case 'prototype': {
      // Click-through prototype: screens in a device frame, tap areas move between them.
      const screens = (b.screens || []).filter((x) => x.src);
      if (!screens.length) return '';
      const device = b.device === 'desktop' ? 'desktop' : 'phone';
      const target = (to, i) => (to === '' || to == null || to === 'next' ? Math.min(i + 1, screens.length - 1) : to === 'back' ? Math.max(i - 1, 0) : Math.max(0, Math.min(screens.length - 1, +to - 1)));
      return `<figure class="b b-proto">
    <div class="proto proto-${device}" data-proto>
      <div class="proto-screen">
        ${screens.map((x, i) => `<div class="proto-step${i ? '' : ' is-on'}" data-step="${i}"${i ? ' hidden' : ''}>
          ${img(h, x.src, x.alt || `Screen ${i + 1}`, { cls: 'proto-img' })}
          ${(x.hotspots || []).map((hs) => `<button type="button" class="proto-hot" style="left:${+hs.x}%;top:${+hs.y}%;width:${+hs.w}%;height:${+hs.h}%" data-to="${target(hs.to, i)}" aria-label="${esc(hs.label || 'Go to screen ' + (target(hs.to, i) + 1))}"></button>`).join('')}
          ${(x.hotspots || []).length ? '' : `<button type="button" class="proto-hot proto-hot-all" data-to="${i === screens.length - 1 ? 0 : i + 1}" aria-label="${i === screens.length - 1 ? 'Start again' : 'Next screen'}"></button>`}
        </div>`).join('\n        ')}
      </div>
    </div>
    <div class="proto-bar">
      <span class="proto-hint">Live prototype · tap the screen</span>
      <span class="proto-dots" aria-hidden="true">${screens.map((_, i) => `<i${i ? '' : ' class="is-on"'}></i>`).join('')}</span>
      <button type="button" class="proto-reset">Restart</button>
    </div>
    ${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}
  </figure>`;
    }
    case 'metrics': {
      const items = (b.items || []).filter((m) => String(m.value || '').trim());
      if (!items.length) return '';
      return `<dl class="b b-metrics">
    ${items.map((m) => `<div><dt>${esc(m.label)}</dt><dd>${esc(m.value)}</dd></div>`).join('\n    ')}
  </dl>`;
    }
    default:
      return '';
  }
}

export function renderCase(data, cs, opts = {}) {
  const h = helpers(opts);
  const list = published(data).filter((c) => c.listed !== false || c.slug === cs.slug);
  const idx = list.findIndex((c) => c.slug === cs.slug);
  const next = list.length > 1 ? list[(idx + 1) % list.length] : null;
  const meta = [
    ['Company', cs.company],
    ['Year', cs.year],
    ['Duration', cs.duration],
    ['Role', cs.role],
    ['Team', cs.team],
  ].filter(([, v]) => v);
  const body = `
<article class="case">
  <header class="wrap case-head">
    <a class="back" href="${h.link('')}#work">← All work</a>
    <h1>${esc(cs.title)}</h1>
    ${cs.subtitle ? `<p class="case-subtitle">${esc(cs.subtitle)}</p>` : ''}
    ${(cs.tags || []).length ? `<p class="case-tags">${cs.tags.map(esc).join(' · ')}</p>` : ''}
  </header>
  ${cs.cover ? `<figure class="wrap case-cover">${img(h, cs.cover, cs.coverAlt || cs.title, { eager: true })}</figure>` : ''}
  <section class="wrap case-overview">
    <p class="case-summary">${esc(cs.summary || '')}</p>
    ${meta.length ? `<dl class="case-meta">${meta.map(([k, v]) => {
      const co = k === 'Company' && companyFor(data, v);
      return `<div><dt>${k}</dt><dd>${co ? `<a class="co-link" href="${h.link('company/' + companySlug(co) + '/')}">${esc(v)} →</a>` : esc(v)}</dd></div>`;
    }).join('')}</dl>` : ''}
  </section>
  <div class="wrap case-body">
  ${(cs.blocks || []).map((b, i) => { const html = block(b, h); return opts.editable && html ? html.replace(/^(\s*<\w+)/, `$1 data-edit-block="${i}"`) : html; }).join('\n  ')}
  </div>
  ${next && next.slug !== cs.slug ? `
  <nav class="wrap case-next" aria-label="Next case study">
    <a href="${h.link('work/' + next.slug + '/')}">
      <span class="case-next-label">Next case study</span>
      <span class="case-next-title">${esc(next.title)} <span aria-hidden="true">→</span></span>
      <span class="case-next-sub">${esc(next.subtitle || '')}</span>
    </a>
  </nav>` : ''}
</article>`;
  return layout(data, opts, { title: cs.title, description: cs.summary || cs.subtitle, active: 'work', body, image: cs.cover });
}

// Company page: what the company does, my role there, the team, its website, and its case studies.
export function renderCompany(data, co, opts = {}) {
  const h = helpers(opts);
  const xp = (data.about?.experience || []).find((x) => x.company === co.name) || {};
  const cases = published(data).filter((c) => c.company === co.name);
  const team = (co.team || []).filter((t) => t.name);
  const impact = (co.impact || []).filter((m) => m.value && m.label);
  const meta = [
    ['Role', xp.role],
    ['Years', co.years || [xp.start, xp.end].filter(Boolean).join(' – ')],
    ['Industry', xp.detail],
  ].filter(([, v]) => v);
  const site = co.url ? co.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : '';
  const body = `
<article class="company">
  <header class="wrap case-head">
    <a class="back" href="${h.link('')}">← Home</a>
    <h1>${esc(co.name)}</h1>
    ${co.intro ? `<p class="case-subtitle">${esc(co.intro)}</p>` : ''}
  </header>
  ${co.illustration ? `<figure class="wrap co-art">${img(h, co.illustration, co.illustrationAlt || co.name, { eager: true })}</figure>` : ''}
  <section class="wrap case-overview">
    <div class="case-summary co-about">${md(co.about)}</div>
    <dl class="case-meta">
      ${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}
      ${team.length ? `<div><dt>Team</dt><dd>${team.map((t) => `${esc(t.name)} <span class="co-role">${esc(t.role)}</span>`).join('<br>')}</dd></div>` : ''}
      ${co.url ? `<div><dt>Website</dt><dd><a class="co-link" href="${esc(safeHref(co.url))}" target="_blank" rel="noopener">${esc(site)} ↗</a></dd></div>` : ''}
    </dl>
  </section>
  ${impact.length ? `<section class="wrap co-impact-wrap" aria-labelledby="co-impact-title"><div class="co-impact">
    <h2 class="label" id="co-impact-title">Impact</h2>
    ${co.impactIntro ? `<p class="co-impact-intro">${esc(co.impactIntro)}</p>` : ''}
    <dl class="co-impact-grid">
      ${impact.map((m) => { const c = m.case && cases.find((x) => x.slug === m.case); return `<div><dt>${esc(m.label)}${c ? ` <a class="co-impact-src" href="${h.link('work/' + c.slug + '/')}">${esc(c.title)} →</a>` : ''}</dt><dd>${esc(m.value)}</dd></div>`; }).join('\n      ')}
    </dl>
  </div></section>` : ''}
  ${xp.description ? `<section class="wrap b b-text co-work"><h2>My role</h2><div class="prose">${md(xp.description)}</div></section>` : ''}
  ${cases.length ? `<section class="wrap work co-cases" aria-labelledby="co-cases-title">
    <div class="section-head"><h2 id="co-cases-title">Case studies</h2></div>
    <div class="grid">${cases.map((c, i) => card(c, h, i)).join('\n    ')}</div>
  </section>` : ''}
</article>`;
  return layout(data, opts, { title: co.name, description: co.intro, active: '', body, image: co.illustration || cases[0]?.cover });
}

export function renderAbout(data, opts = {}) {
  const h = helpers(opts);
  const a = data.about || {};
  const list = (title, items) =>
    items?.length ? `<div class="about-list"><h3>${title}</h3><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  const body = `
<section class="wrap about-head${a.photo ? ' has-photo' : ''}">
  <h1>${esc(a.heading || '')}</h1>
  ${a.photo ? `<figure class="about-photo">${img(h, a.photo, data.settings?.name || '', { eager: true })}</figure>` : ''}
</section>
<section class="wrap about-body">
  <h2 class="label">About</h2>
  <div class="prose">${md(a.body)}</div>
</section>
${(a.experience || []).length ? `
<section class="wrap about-section">
  <h2 class="label">Experience</h2>
  <ol class="xp">
    ${a.experience.map((x) => `<li>
      <p class="xp-dates">${esc([x.start, x.end].filter(Boolean).join(' – '))}</p>
      <div>
        <h3>${esc(x.role)} <span>at ${esc(x.company)}</span></h3>
        ${x.detail ? `<p class="xp-detail">${esc(x.detail)}</p>` : ''}
        ${x.description ? `<p class="xp-desc">${esc(x.description)}</p>` : ''}
      </div>
    </li>`).join('\n    ')}
  </ol>
</section>` : ''}
${(a.education || []).length ? `
<section class="wrap about-section">
  <h2 class="label">Education</h2>
  <ol class="xp">
    ${a.education.map((x) => `<li><p class="xp-dates">${esc(x.year)}</p><div><h3>${esc(x.title)}</h3><p class="xp-detail">${esc(x.school)}</p></div></li>`).join('\n    ')}
  </ol>
</section>` : ''}
<section class="wrap about-section">
  <h2 class="label">Toolkit</h2>
  <div class="about-lists">
    ${list('Skills', a.skills)}
    ${list('Tools', a.tools)}
    ${list('Languages', a.languages)}
  </div>
</section>
${docs(data).length ? `<section class="wrap docs-section" aria-labelledby="docs-title">
  <div class="section-head"><h2 id="docs-title">CV &amp; portfolio</h2></div>
  ${documents(data, h)}
</section>` : ''}`;
  return layout(data, opts, { title: 'About', active: 'about', body, description: a.heading });
}

export function renderLegal(data, kind, opts = {}) {
  const title = kind === 'imprint' ? 'Imprint' : 'Privacy';
  const body = `
<section class="wrap legal">
  <h1>${title}</h1>
  <div class="prose">${md(data.legal?.[kind] || '')}</div>
</section>`;
  return layout(data, opts, { title, body });
}

export function renderNotFound(data, opts = {}) {
  const h = helpers(opts);
  const body = `<section class="wrap legal"><h1>Page not found</h1><div class="prose"><p><a href="${h.link('')}">Back to the homepage</a></p></div></section>`;
  return layout(data, opts, { title: 'Not found', body });
}
