// Portfolio admin. Edits content/site.json and images, previews live,
// and publishes by committing to the site's GitHub repository.
import { renderHome, renderCase, renderAbout, renderLegal } from '../assets/render.js';

/* ---------- Small utilities ---------- */
const $ = (s, el = document) => el.querySelector(s);
const LS_DRAFT = 'portfolio.draft';
const LS_CONN = 'portfolio.github';
const slugify = (s) =>
  String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const rand = () => Math.random().toString(36).slice(2, 6);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const clone = (o) => JSON.parse(JSON.stringify(o));

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(kid));
  return el;
}

let toastT;
function toast(msg, type = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show ' + type;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = 'toast'), type === 'error' ? 6000 : 3200);
}

/* ---------- State ---------- */
let data = null;
let baseSha = null; // commit the draft is based on
let dirty = false;
let restoredAt = null;
let view = { kind: 'profile' };
let localMode = false; // admin opened from this folder with `node serve.js`: saves go straight to disk
const uploads = new Map(); // path -> { blob, url }
const autoSlug = new WeakSet(); // case studies whose slug follows the title
const collapsed = new WeakSet(); // collapsed list items

/* ---------- IndexedDB for pending uploads ---------- */
const idb = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('portfolio-admin', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('uploads');
      r.onsuccess = () => res((this.db = r.result));
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('uploads', mode);
      const out = fn(t.objectStore('uploads'));
      t.oncomplete = () => res(out?.result);
      t.onerror = () => rej(t.error);
    });
  },
  put: (k, v) => idb.tx('readwrite', (s) => s.put(v, k)),
  del: (k) => idb.tx('readwrite', (s) => s.delete(k)),
  clear: () => idb.tx('readwrite', (s) => s.clear()),
  async all() {
    const db = await this.open();
    return new Promise((res, rej) => {
      const out = [];
      const c = db.transaction('uploads').objectStore('uploads').openCursor();
      c.onsuccess = () => { const cur = c.result; if (cur) { out.push([cur.key, cur.value]); cur.continue(); } else res(out); };
      c.onerror = () => rej(c.error);
    });
  },
};

/* ---------- GitHub ---------- */
const getConn = () => { try { return JSON.parse(localStorage.getItem(LS_CONN)) || null; } catch { return null; } };
async function gh(path, { method = 'GET', body, conn = getConn() } = {}) {
  if (!conn?.token) throw new Error('Not connected to GitHub.');
  const url = path.startsWith('http') ? path : `https://api.github.com/repos/${conn.owner}/${conn.repo}${path}`;
  const r = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${conn.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (!r.ok) {
    let msg = `GitHub said ${r.status}`;
    try { const j = await r.json(); if (j.message) msg += `: ${j.message}`; } catch {}
    if (r.status === 401) msg = 'GitHub rejected the token. It may have expired: create a new one in Settings.';
    if (r.status === 404) msg = 'Repository or branch not found, or the token has no access to it.';
    throw new Error(msg);
  }
  return r.status === 204 ? null : r.json();
}
const b64ToText = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const blobToB64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });

async function fetchRemote() {
  const c = getConn();
  const ref = await gh(`/git/ref/heads/${encodeURIComponent(c.branch)}`);
  const sha = ref.object.sha;
  const file = await gh(`/contents/content/site.json?ref=${sha}`);
  return { data: JSON.parse(b64ToText(file.content)), sha };
}
async function fetchLocal() {
  const r = await fetch('../content/site.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('Could not load content/site.json');
  return r.json();
}

/* ---------- Draft persistence ---------- */
const saveDraft = debounce(() => {
  try { localStorage.setItem(LS_DRAFT, JSON.stringify({ data, baseSha, savedAt: Date.now() })); } catch (e) { console.warn(e); }
}, 400);
function readDraft() { try { return JSON.parse(localStorage.getItem(LS_DRAFT)); } catch { return null; } }

function changed({ structure = false } = {}) {
  dirty = true;
  saveDraft();
  updateStatus();
  schedulePreview();
  if (structure) renderEditor();
  refreshNavSoon();
}

function updateStatus() {
  const s = $('#status');
  const n = uploads.size;
  if (dirty || n) { s.textContent = `${localMode ? 'Unsaved' : 'Unpublished'} changes${n ? ` · ${n} new file${n > 1 ? 's' : ''}` : ''}`; s.className = 'status dirty'; }
  else { s.textContent = localMode ? 'Saved on this computer' : getConn() ? 'All changes published' : ''; s.className = 'status'; }
  $('#publishBtn').disabled = !(dirty || n);
}

/* ---------- Images ---------- */
async function processImage(file) {
  const type = file.type;
  if (/svg|gif/.test(type)) return { blob: file, ext: type.includes('svg') ? 'svg' : 'gif' };
  const bmp = await createImageBitmap(file);
  const max = 2400;
  const scale = Math.min(1, max / bmp.width);
  const isPng = type === 'image/png';
  if (scale === 1 && file.size < 900_000 && /jpeg|png|webp/.test(type)) return { blob: file, ext: isPng ? 'png' : type.includes('webp') ? 'webp' : 'jpg' };
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((res) => c.toBlob(res, isPng ? 'image/png' : type.includes('webp') ? 'image/webp' : 'image/jpeg', 0.86));
  return { blob, ext: isPng ? 'png' : type.includes('webp') ? 'webp' : 'jpg' };
}
const VIDEO_MAX_MB = 40;
const isVideoFile = (f) => /^video\/(mp4|webm|quicktime)$/.test(f?.type || '');
const isVideoPath = (p) => /\.(mp4|webm|mov|m4v)$/i.test(String(p || ''));
async function addUpload(file, folder, { keepType = false } = {}) {
  const base = slugify(file.name.replace(/\.[^.]+$/, '')) || 'file';
  let blob = file, ext = (file.name.split('.').pop() || 'bin').toLowerCase();
  const video = isVideoFile(file);
  if (video) ext = file.type.includes('webm') ? 'webm' : file.type.includes('quicktime') ? 'mov' : 'mp4';
  else if (!keepType) ({ blob, ext } = await processImage(file));
  const dir = keepType && !video ? 'content/files' : `content/images/${folder || 'site'}`;
  const path = `${dir}/${base}-${rand()}.${ext}`;
  uploads.set(path, { blob, url: URL.createObjectURL(blob) });
  try { await idb.put(path, blob); } catch (e) { console.warn('Could not keep the file for later', e); }
  return path;
}
function dropUpload(path) {
  if (!uploads.has(path)) return;
  URL.revokeObjectURL(uploads.get(path).url);
  uploads.delete(path);
  idb.del(path).catch(() => {});
}
const srcOf = (p) => (!p ? '' : uploads.get(p)?.url || (/^(https?:|data:|blob:)/.test(p) ? p : '../' + p));

/* ---------- Field builders ---------- */
function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', {}, label, hint ? h('small', {}, hint) : null), input);
}
function text(obj, key, label, { multiline = false, tall = false, placeholder = '', hint = '', type = 'text', onInput, silent = false } = {}) {
  const input = multiline
    ? h('textarea', { class: tall ? 'tall' : '', placeholder, rows: tall ? 8 : 3 })
    : h('input', { type, placeholder, autocomplete: 'off', spellcheck: type === 'text' });
  input.value = obj[key] ?? '';
  input.addEventListener('input', () => { obj[key] = input.value; onInput?.(input.value, input); if (!silent) changed(); });
  return field(label, input, hint);
}
function lines(obj, key, label, hint = 'One per line') {
  const input = h('textarea', { rows: 5 });
  input.value = (obj[key] || []).join('\n');
  input.addEventListener('input', () => { obj[key] = input.value.split('\n').map((s) => s.trim()).filter(Boolean); changed(); });
  return field(label, input, hint);
}
function commaList(obj, key, label, hint = 'Separate with commas') {
  const input = h('input', { type: 'text' });
  input.value = (obj[key] || []).join(', ');
  input.addEventListener('input', () => { obj[key] = input.value.split(',').map((s) => s.trim()).filter(Boolean); changed(); });
  return field(label, input, hint);
}
function toggle(obj, key, label, onChange) {
  const input = h('input', { type: 'checkbox' });
  input.checked = !!obj[key];
  input.addEventListener('change', () => { obj[key] = input.checked; onChange?.(input.checked); changed(); });
  return h('label', { class: 'toggle' }, input, label);
}
function row(...kids) { return h('div', { class: 'row', style: { '--cols': kids.length } }, kids); }
function card(title, hint, ...kids) {
  return h('section', { class: 'card' },
    title ? h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, title), hint ? h('p', { class: 'hint' }, hint) : null)) : null,
    kids);
}

function imageField(obj, key, label, { folder = 'site', altKey, video = false, hint = video ? `Image (JPG, PNG, WebP) or video (MP4, WebM, up to ${VIDEO_MAX_MB} MB). Videos play muted on a loop.` : 'JPG, PNG or WebP. Large images are resized automatically.' } = {}) {
  const ph = h('div', { class: 'ph', tabindex: 0, role: 'button', 'aria-label': `Choose ${label}` });
  const file = h('input', { type: 'file', accept: video ? 'image/*,video/mp4,video/webm,video/quicktime' : 'image/*', hidden: true });
  const pending = h('span', { class: 'pending' });
  const paint = () => {
    const p = obj[key];
    const vid = isVideoPath(p);
    ph.style.backgroundImage = p && !vid ? `url("${srcOf(p)}")` : '';
    ph.classList.toggle('has', !!p);
    ph.textContent = p ? '' : video ? 'Drop image or video' : 'Drop image';
    if (vid) ph.append(h('video', { src: srcOf(p), muted: true, loop: true, autoplay: true, playsinline: true }));
    pending.textContent = uploads.has(p) ? (localMode ? 'New, saved into the folder when you press Save' : 'New, will upload on publish') : '';
  };
  const take = async (f) => {
    if (!f) return;
    if (isVideoFile(f)) {
      if (!video) return toast('Videos can go in a Gallery or Image block.', 'error');
      if (f.size > VIDEO_MAX_MB * 1e6) return toast(`This video is ${Math.round(f.size / 1e6)} MB. Please keep it under ${VIDEO_MAX_MB} MB (export at 1280px wide, H.264, no sound).`, 'error');
    } else if (!f.type.startsWith('image/')) return toast(video ? 'Please choose an image or an MP4/WebM video.' : 'Please choose an image file.', 'error');
    ph.textContent = 'Processing…';
    try {
      const old = obj[key];
      obj[key] = await addUpload(f, folder);
      if (old && uploads.has(old)) dropUpload(old);
      paint();
      changed();
    } catch (e) { toast('Could not read this image: ' + e.message, 'error'); paint(); }
  };
  ph.addEventListener('click', () => file.click());
  ph.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
  ph.addEventListener('dragover', (e) => { e.preventDefault(); ph.classList.add('drag'); });
  ph.addEventListener('dragleave', () => ph.classList.remove('drag'));
  ph.addEventListener('drop', (e) => { e.preventDefault(); ph.classList.remove('drag'); take(e.dataTransfer.files[0]); });
  file.addEventListener('change', () => take(file.files[0]));
  paint();
  const ctrl = h('div', { class: 'ctrl' },
    h('div', { class: 'field' }, h('span', {}, label), h('p', { class: 'hint' }, hint)),
    h('div', { class: 'btns' },
      h('button', { type: 'button', class: 'btn small', onclick: () => file.click() }, obj[key] ? 'Replace' : 'Upload'),
      obj[key] ? h('button', { type: 'button', class: 'btn small ghost danger', onclick: () => { const old = obj[key]; obj[key] = ''; if (uploads.has(old)) dropUpload(old); changed({ structure: true }); } }, 'Remove') : null),
    pending,
    altKey ? text(obj, altKey, 'Alt text', { hint: 'Describe the image for screen readers' }) : null,
    file);
  return h('div', { class: 'imgfield' }, ph, ctrl);
}

/* A list of objects with move / delete / collapse controls. */
let dragging = null; // { arr, from }
function listEditor(arr, { kindOf, titleOf, renderItem, extraHead, empty = 'Nothing here yet.', anchor }) {
  const wrap = h('div', { class: 'list' });
  if (!arr.length) wrap.append(h('p', { class: 'hint' }, empty));
  arr.forEach((item, i) => {
    const titleEl = h('b', {}, titleOf(item) || '');
    const handle = h('span', { class: 'drag-handle', title: 'Drag to reorder', 'aria-hidden': 'true', draggable: 'true' }, '⠿');
    const el = h('div', { class: 'item' + (collapsed.has(item) ? ' collapsed' : ''), 'data-idx': i, ...(anchor ? { 'data-anchor': anchor } : {}) },
      h('div', { class: 'item-head' },
        handle,
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Collapse or expand', onclick: () => { collapsed.has(item) ? collapsed.delete(item) : collapsed.add(item); el.classList.toggle('collapsed'); } }, collapsed.has(item) ? '▸' : '▾'),
        h('span', { class: 'kind' }, kindOf(item), titleEl),
        extraHead ? extraHead(item, i) : null,
        h('button', { type: 'button', class: 'icon-btn', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); changed({ structure: true }); } }, '↑'),
        h('button', { type: 'button', class: 'icon-btn', title: 'Move down', 'aria-label': 'Move down', disabled: i === arr.length - 1, onclick: () => { arr.splice(i + 1, 0, arr.splice(i, 1)[0]); changed({ structure: true }); } }, '↓'),
        h('button', { type: 'button', class: 'icon-btn', title: 'Duplicate', 'aria-label': 'Duplicate', onclick: () => { arr.splice(i + 1, 0, clone(item)); changed({ structure: true }); } }, '⧉'),
        h('button', { type: 'button', class: 'icon-btn', title: 'Delete', 'aria-label': 'Delete', onclick: () => { if (confirm('Delete this item?')) { arr.splice(i, 1); changed({ structure: true }); } } }, '✕')),
      renderItem(item, () => (titleEl.textContent = titleOf(item) || '')));
    // Drag and drop: only start from the handle, so text inside stays selectable.
    handle.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      try { e.dataTransfer.setDragImage(el, 20, 20); } catch {}
      dragging = { arr, from: i };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(i));
      requestAnimationFrame(() => el.classList.add('is-dragging'));
    });
    handle.addEventListener('dragend', (e) => { e.stopPropagation(); el.classList.remove('is-dragging'); wrap.querySelectorAll(':scope > .item').forEach((x) => x.classList.remove('drop-before', 'drop-after')); dragging = null; });
    el.addEventListener('dragover', (e) => {
      if (!dragging || dragging.arr !== arr) return;
      e.preventDefault(); e.stopPropagation();
      const r = el.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      el.classList.toggle('drop-after', after);
      el.classList.toggle('drop-before', !after);
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
    el.addEventListener('drop', (e) => {
      if (!dragging || dragging.arr !== arr) return;
      e.preventDefault(); e.stopPropagation();
      const after = el.classList.contains('drop-after');
      el.classList.remove('drop-before', 'drop-after');
      const from = dragging.from;
      let to = i + (after ? 1 : 0);
      if (from < to) to--;
      dragging = null;
      if (to === from) return;
      arr.splice(to, 0, arr.splice(from, 1)[0]);
      changed({ structure: true });
    });
    wrap.append(el);
  });
  return wrap;
}

/* ---------- Views ---------- */
const VIEWS = {
  profile: { title: 'Home & profile', render: viewProfile },
  about: { title: 'About page', render: viewAbout },
  cases: { title: 'Case studies', render: viewCases },
  case: { title: '', render: viewCase },
  legal: { title: 'Imprint & privacy', render: viewLegal },
  settings: { title: 'Publishing settings', render: viewSettings },
};

function draftBanner() {
  if (!restoredAt) return null;
  return h('div', { class: 'banner' },
    h('span', {}, `Restored your unpublished changes from ${new Date(restoredAt).toLocaleString()}.`),
    h('button', { type: 'button', class: 'btn small', onclick: discardDraft }, 'Discard them'));
}

function viewProfile() {
  const s = data.settings, home = data.home, t = (data.testimonial ||= { show: false, text: '', author: '', role: '' });
  s.availability ||= { show: false, text: '' };
  home.hero ||= { show: false, title: '', word: '', cta: 'View my work', year: '' };
  return [
    draftBanner(),
    card('Cover (top of the homepage)', 'Full-screen cover built from live text, your signature (the logo below), your links and the big title artwork.',
      toggle(home.hero, 'show', 'Show the cover'),
      row(text(home.hero, 'title', 'Title', { placeholder: 'Senior UX/UI Designer' }), text(home.hero, 'cta', 'Button text', { placeholder: 'View my work' }), text(home.hero, 'year', 'Year')),
      imageField(home.hero, 'word', 'Title artwork', { folder: 'site', hint: 'PNG or WebP with a transparent background. Keep the same framing as now.' })),
    card('Intro', 'The big statement at the top of the homepage. The first part is dark, the rest is grey.',
      row(text(s, 'name', 'Name'), text(s, 'role', 'Title')),
      imageField(s, 'wordmark', 'Logo / signature (top left)', { folder: 'site', hint: 'SVG or PNG on a transparent background. Leave empty to show your name as text.' }),
      text(home, 'lead', 'Statement, dark part', { multiline: true }),
      text(home, 'rest', 'Statement, grey part', { multiline: true }),
      ),
    card('Contact & links', 'Shown as buttons under the statement and in the footer.',
      row(text(s, 'email', 'Email', { type: 'email' }), text(s, 'location', 'Location')),
      linksEditor(s)),
    card('Availability & background', null,
      toggle(s.availability, 'show', 'Show availability'),
      text(s.availability, 'text', 'Availability text'),
      previouslyEditor(s),
      ),
    card('Working on', 'Side projects shown under your case studies, with a status and a progress bar. Good for work that isn’t a full case study yet.',
      ...viewWorkingOn(home)),
    card('CV & portfolio', 'Shown as file blocks (preview, open, download) on the homepage and the about page. The CV also gets an icon in the footer.',
      viewDocs(),
      h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { data.documents.push({ label: '', file: '', thumb: '', updated: '' }); changed({ structure: true }); } }, '+ Add file'))),
    card('Testimonial', 'Quote shown below your work on the homepage.',
      toggle(t, 'show', 'Show testimonial'),
      text(t, 'text', 'Quote', { multiline: true, tall: true }),
      row(text(t, 'author', 'Name'), text(t, 'role', 'Role'))),
    card('Contact section', 'The block at the bottom of every page.',
      text(s, 'contactText', 'Contact line', { placeholder: 'Let’s work together.' })),
    card('Search & sharing', 'What Google and link previews show.',
      text(s, 'siteTitle', 'Site title'),
      text(s, 'metaDescription', 'Description', { multiline: true })),
  ];
}

/* A PDF (or other file) upload with open link, used for the CV & portfolio blocks. */
function fileField(obj, key, label, { accept = 'application/pdf', max = 15 } = {}) {
  const input = h('input', { type: 'file', accept, hidden: true });
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    if (f.size > max * 1024 * 1024) return toast(`That file is over ${max} MB. Please compress it first.`, 'error');
    const old = obj[key];
    obj[key] = await addUpload(f, 'files', { keepType: true });
    if (old && uploads.has(old)) dropUpload(old);
    changed({ structure: true });
  });
  return h('div', { class: 'field' }, h('span', {}, label),
    h('div', { class: 'add-row' },
      obj[key] ? h('a', { href: srcOf(obj[key]), target: '_blank', rel: 'noopener' }, obj[key].split('/').pop()) : h('span', { class: 'hint' }, 'No file yet'),
      uploads.has(obj[key]) ? h('span', { class: 'pending' }, (localMode ? 'New, saved into the folder when you press Save' : 'New, will upload on publish')) : null,
      h('button', { type: 'button', class: 'btn small', onclick: () => input.click() }, obj[key] ? 'Replace file' : 'Upload file'),
      input));
}

function select(obj, key, label, options) {
  const el = h('select', {}, options.map((o) => h('option', { value: o }, o)));
  el.value = obj[key] || options[0];
  el.addEventListener('change', () => { obj[key] = el.value; changed(); });
  return field(label, el);
}

function viewDocs() {
  data.documents ||= [];
  return listEditor(data.documents, {
    kindOf: () => 'File',
    titleOf: (d) => d.label,
    renderItem: (d, retitle) => h('div', { style: { display: 'grid', gap: '12px' } },
      row(text(d, 'label', 'Name', { onInput: retitle, placeholder: 'CV' }), text(d, 'updated', 'Updated', { placeholder: 'Dec 2026' })),
      fileField(d, 'file', 'PDF'),
      imageField(d, 'thumb', 'Preview image', { folder: 'site', hint: 'A screenshot of the first page. The size and type are shown automatically.' })),
  });
}

function viewWorkingOn(home) {
  const w = (home.workingOn ||= { show: false, title: 'Working on', intro: '', items: [] });
  w.items ||= [];
  return [
    toggle(w, 'show', 'Show “Working on” on the homepage'),
    text(w, 'title', 'Section title'),
    listEditor(w.items, {
      kindOf: () => 'Project',
      titleOf: (x) => x.title,
      renderItem: (x, retitle) => h('div', { style: { display: 'grid', gap: '12px' } },
        row(text(x, 'title', 'Name', { onInput: retitle }), select(x, 'status', 'Status', ['In progress', 'Idea', 'Paused', 'Shipped']), text(x, 'progress', 'Progress %', { type: 'number' })),
        text(x, 'note', 'One-line description', { multiline: true }),
        row(caseSelect(x, 'page', 'Opens a page on your site', 'No page (use the link)'), text(x, 'link', 'Or an outside link', { type: 'url', placeholder: 'https://' })),
        imageField(x, 'cover', 'Image', { folder: 'working-on', altKey: 'coverAlt' })),
    }),
    h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { w.items.unshift({ title: '', note: '', status: 'In progress', progress: 10, link: '', cover: '', coverAlt: '' }); changed({ structure: true }); } }, '+ Add project')),
  ];
}

function caseSelect(obj, key, label, none) {
  const sel = h('select', {}, h('option', { value: '' }, none), (data.caseStudies || []).map((c) => h('option', { value: c.slug }, c.title || c.slug)));
  sel.value = obj[key] || '';
  sel.addEventListener('change', () => { obj[key] = sel.value; changed(); });
  return field(label, sel, 'A case study, even one hidden from the work grid');
}

function previouslyEditor(s) {
  s.previously = (s.previously || []).map((p) => (typeof p === 'string' ? { name: p, url: '' } : p));
  const box = h('div', { class: 'field' }, h('span', {}, 'Previously at'), h('p', { class: 'hint' }, 'Each company links to its website when you add one.'));
  s.previously.forEach((p, i) =>
    box.append(h('div', { class: 'row', style: { '--cols': 3, gridTemplateColumns: '1fr 2fr auto', alignItems: 'end' } },
      text(p, 'name', '', { placeholder: 'Company' }),
      text(p, 'url', '', { type: 'url', placeholder: 'https://' }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove company', onclick: () => { s.previously.splice(i, 1); changed({ structure: true }); } }, '✕'))));
  box.append(h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { s.previously.push({ name: '', url: '' }); changed({ structure: true }); } }, '+ Add company')));
  return box;
}

function linksEditor(s) {
  s.links ||= [];
  const box = h('div', { class: 'list' });
  s.links.forEach((l, i) =>
    box.append(h('div', { class: 'row', style: { '--cols': 3, gridTemplateColumns: '1fr 2fr auto', alignItems: 'end' } },
      text(l, 'label', i ? '' : 'Label'),
      text(l, 'url', i ? '' : 'URL', { type: 'url', placeholder: 'https://' }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove link', onclick: () => { s.links.splice(i, 1); changed({ structure: true }); } }, '✕'))));
  box.append(h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { s.links.push({ label: '', url: '' }); changed({ structure: true }); } }, '+ Add link')));
  return box;
}

function viewAbout() {
  const a = data.about;
  a.experience ||= []; a.education ||= [];
  return [
    draftBanner(),
    card('Heading & photo', null,
      text(a, 'heading', 'Heading', { multiline: true }),
      imageField(a, 'photo', 'Portrait (optional)', { folder: 'about', hint: 'Shown next to the heading. Portrait format works best.' })),
    card('Bio', 'Use a blank line between paragraphs. **bold**, *italic* and [links](https://…) work.',
      text(a, 'body', 'Text', { multiline: true, tall: true })),
    card('Experience', null,
      listEditor(a.experience, {
        kindOf: () => 'Role',
        titleOf: (x) => [x.role, x.company].filter(Boolean).join(' at '),
        renderItem: (x, retitle) => h('div', { style: { display: 'grid', gap: '12px' } },
          row(text(x, 'role', 'Role', { onInput: retitle }), text(x, 'company', 'Company', { onInput: retitle })),
          row(text(x, 'start', 'Start', { placeholder: 'Apr 2024' }), text(x, 'end', 'End', { placeholder: 'Present' }), text(x, 'detail', 'Industry / note')),
          text(x, 'description', 'Description', { multiline: true })),
      }),
      h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { a.experience.unshift({ company: '', role: '', start: '', end: '', detail: '', description: '' }); changed({ structure: true }); } }, '+ Add role'))),
    card('Education', null,
      listEditor(a.education, {
        kindOf: () => 'Education',
        titleOf: (x) => x.title,
        renderItem: (x, retitle) => row(text(x, 'title', 'Title', { onInput: retitle }), text(x, 'school', 'School'), text(x, 'year', 'Year')),
      }),
      h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { a.education.push({ title: '', school: '', year: '' }); changed({ structure: true }); } }, '+ Add education'))),
    card('Toolkit', null, row(lines(a, 'skills', 'Skills'), lines(a, 'tools', 'Tools'), lines(a, 'languages', 'Languages'))),
  ];
}

function newCase() {
  const n = data.caseStudies.length + 1;
  const cs = {
    slug: `new-case-study-${rand()}`, published: false, title: 'New case study', subtitle: '', tags: [],
    cover: '', coverAlt: '', company: '', year: String(new Date().getFullYear()), duration: '', role: '', team: '', summary: '',
    blocks: [
      { type: 'metrics', items: [{ value: '', label: '' }, { value: '', label: '' }, { value: '', label: '' }] },
      { type: 'text', heading: 'Context', body: '' },
      { type: 'text', heading: 'Challenge', body: '' },
      { type: 'image', src: '', alt: '', caption: '' },
      { type: 'text', heading: 'Approach', body: '' },
      { type: 'text', heading: 'Results', body: '' },
    ],
  };
  autoSlug.add(cs);
  data.caseStudies.unshift(cs);
  changed();
  go({ kind: 'case', index: 0 });
  void n;
}

function viewCases() {
  const list = data.caseStudies;
  return [
    draftBanner(),
    card('Your case studies', 'Shown on the homepage in this order. Drafts stay hidden until you switch them on.',
      h('div', { class: 'case-list' },
        list.map((c, i) => h('div', { class: 'case-row' },
          h('div', { class: 'thumb', style: { backgroundImage: c.cover ? `url("${srcOf(c.cover)}")` : '' } }),
          h('div', {}, h('b', {}, c.title || 'Untitled', h('span', { class: 'badge' + (c.published === false ? ' draft' : '') }, c.published === false ? 'Draft' : 'Live')),
            h('small', {}, [c.year, (c.tags || []).join(', ')].filter(Boolean).join(' · '))),
          h('div', { class: 'acts' },
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { list.splice(i - 1, 0, list.splice(i, 1)[0]); changed({ structure: true }); } }, '↑'),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move down', disabled: i === list.length - 1, onclick: () => { list.splice(i + 1, 0, list.splice(i, 1)[0]); changed({ structure: true }); } }, '↓'),
            h('button', { type: 'button', class: 'btn small', onclick: () => go({ kind: 'case', index: i }) }, 'Edit'))))),
      h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn primary small', onclick: newCase }, '+ New case study'))),
    card('Companies', 'Each company listed here gets its own page (what it does, your role from the About page, the team, its website and its case studies). “Previously at” and the Company field on case studies link to it. The name must match exactly.',
      viewCompanies(),
      h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { data.companies.push({ name: '', years: '', url: '', intro: '', about: '', designed: '', team: [], illustration: '', illustrationAlt: '', photo: '', photoAlt: '' }); changed({ structure: true }); } }, '+ Add company'))),
  ];
}

function viewCompanies() {
  data.companies ||= [];
  return listEditor(data.companies, {
    kindOf: () => 'Company',
    titleOf: (c) => c.name,
    renderItem: (c, retitle) => {
      c.team ||= [];
      c.impact ||= [];
      return h('div', { style: { display: 'grid', gap: '12px' } },
        row(text(c, 'name', 'Name', { onInput: retitle }), text(c, 'years', 'Years', { placeholder: '2024–2026' }), text(c, 'url', 'Website (optional)', { type: 'url', placeholder: 'https://' })),
        text(c, 'intro', 'Intro line (large)', { multiline: true }),
        text(c, 'about', 'What is it', { multiline: true, hint: 'One short paragraph works best.' }),
        h('div', { class: 'field' }, h('span', {}, 'Team'),
          ...c.team.map((t, i) => h('div', { class: 'row', style: { '--cols': 3, gridTemplateColumns: '1fr 1fr auto', alignItems: 'end' } },
            text(t, 'role', '', { placeholder: 'Role' }), text(t, 'name', '', { placeholder: 'Name' }),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove person', onclick: () => { c.team.splice(i, 1); changed({ structure: true }); } }, '✕'))),
          h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { c.team.push({ role: '', name: '' }); changed({ structure: true }); } }, '+ Add person'))),
        text(c, 'impactIntro', 'Impact headline', { multiline: true, hint: 'One sentence above your numbers.' }),
        h('div', { class: 'field' }, h('span', {}, 'Impact numbers'),
          ...c.impact.map((m, i) => {
            const opts = (data.caseStudies || []).filter((x) => x.company === c.name);
            const sel = h('select', {}, h('option', { value: '' }, 'No case study link'), opts.map((x) => h('option', { value: x.slug }, x.title)));
            sel.value = m.case || '';
            sel.addEventListener('change', () => { m.case = sel.value; changed(); });
            return h('div', { class: 'row', style: { '--cols': 4, gridTemplateColumns: '110px 2fr 1.2fr auto', alignItems: 'end' } },
              text(m, 'value', '', { placeholder: '+22%' }), text(m, 'label', '', { placeholder: 'What it measures' }), sel,
              h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove number', onclick: () => { c.impact.splice(i, 1); changed({ structure: true }); } }, '✕'));
          }),
          h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { c.impact.push({ value: '', label: '', case: '' }); changed({ structure: true }); } }, '+ Add number'))),
        imageField(c, 'illustration', 'Illustration / logo artwork', { folder: 'companies', altKey: 'illustrationAlt', hint: 'Wide image on your page background colour (#F7F6F2).' }));
    },
  });
}

const BLOCKS = {
  text: { label: 'Text', make: () => ({ type: 'text', heading: '', body: '' }) },
  image: { label: 'Image', make: () => ({ type: 'image', src: '', alt: '', caption: '', size: 'full' }) },
  images: { label: 'Image pair', make: () => ({ type: 'images', items: [{ src: '', alt: '' }, { src: '', alt: '' }], caption: '' }) },
  metrics: { label: 'Key numbers', make: () => ({ type: 'metrics', items: [{ value: '', label: '' }, { value: '', label: '' }, { value: '', label: '' }] }) },
  quote: { label: 'Quote', make: () => ({ type: 'quote', text: '', author: '', role: '' }) },
  gallery: { label: 'Gallery', make: () => ({ type: 'gallery', title: '', layout: 'grid', caption: '', items: [] }) },
  prototype: { label: 'Prototype', make: () => ({ type: 'prototype', device: 'phone', caption: '', screens: [] }) },
};

/* "Turn into…": switch a block's type and carry over what fits. */
function convertBlock(b, to) {
  const n = BLOCKS[to].make();
  const media = b.type === 'image' ? [{ src: b.src, alt: b.alt, caption: b.caption }]
    : b.type === 'images' || b.type === 'gallery' ? (b.items || []).map((x) => ({ ...x }))
    : b.type === 'prototype' ? (b.screens || []).map((x) => ({ src: x.src, alt: x.alt })) : [];
  const words = b.type === 'text' ? { head: b.heading, body: b.body } : b.type === 'quote' ? { head: b.author, body: b.text } : { head: b.title || '', body: '' };
  if (to === 'text') { n.heading = words.head || ''; n.body = words.body || b.caption || ''; }
  if (to === 'quote') { n.text = words.body || ''; n.author = b.type === 'quote' ? b.author : ''; n.role = b.role || ''; }
  if (to === 'image' && media[0]) Object.assign(n, { src: media[0].src || '', alt: media[0].alt || '', caption: b.caption || media[0].caption || '' });
  if (to === 'images' && media.length) { n.items = media.slice(0, 3).map((x) => ({ src: x.src || '', alt: x.alt || '' })); n.caption = b.caption || ''; }
  if (to === 'gallery') { n.items = media.map((x) => ({ src: x.src || '', alt: x.alt || '', caption: x.caption || '', wide: !!x.wide })); n.caption = b.caption || ''; if (b.type === 'text') n.title = b.heading || ''; }
  if (to === 'prototype' && media.length) { n.screens = media.map((x) => ({ src: x.src || '', alt: x.alt || '', hotspots: [] })); n.caption = b.caption || ''; }
  if (to === 'metrics' && b.type === 'metrics') n.items = b.items;
  return n;
}
function turnInto(arr, i) {
  const b = arr[i];
  const sel = h('select', { class: 'turn-into', title: 'Change this block into another type', 'aria-label': 'Turn into another block type' },
    h('option', { value: '' }, 'Turn into…'),
    Object.entries(BLOCKS).filter(([k]) => k !== b.type).map(([k, v]) => h('option', { value: k }, v.label)));
  sel.addEventListener('change', () => {
    if (!sel.value) return;
    arr[i] = convertBlock(b, sel.value);
    changed({ structure: true });
    toast(`Turned into ${BLOCKS[sel.value].label}. Anything that did not fit was left out.`);
  });
  return sel;
}
function insertBelow(arr, i) {
  const sel = h('select', { class: 'turn-into', title: 'Insert a new block below this one', 'aria-label': 'Insert a block below' },
    h('option', { value: '' }, '+ Insert below'),
    Object.entries(BLOCKS).map(([k, v]) => h('option', { value: k }, v.label)));
  sel.addEventListener('change', () => { if (!sel.value) return; arr.splice(i + 1, 0, BLOCKS[sel.value].make()); changed({ structure: true }); });
  return sel;
}

function blockTitle(b) {
  if (b.type === 'text') return b.heading || (b.body || '').slice(0, 60);
  if (b.type === 'image') return b.caption || b.alt || (b.src || '').split('/').pop();
  if (b.type === 'images') return `${(b.items || []).filter((x) => x.src).length} images`;
  if (b.type === 'metrics') return (b.items || []).map((m) => m.value).filter(Boolean).join('  ·  ');
  if (b.type === 'quote') return b.author || (b.text || '').slice(0, 60);
  if (b.type === 'prototype') return b.caption || `${(b.screens || []).length} screens`;
  if (b.type === 'gallery') { const it = b.items || []; const v = it.filter((x) => isVideoPath(x.src)).length; return b.title || `${it.length - v} images${v ? `, ${v} video${v > 1 ? 's' : ''}` : ''}`; }
  return '';
}

function renderBlock(b, retitle, folder) {
  const box = (...k) => h('div', { style: { display: 'grid', gap: '12px' } }, k);
  switch (b.type) {
    case 'text':
      return box(text(b, 'heading', 'Heading', { onInput: retitle, hint: 'Shown in the left column' }),
        text(b, 'body', 'Text', { multiline: true, tall: true, hint: 'Blank line = new paragraph · "- " = list · **bold**' }),
        toggle(b, 'highlight', 'Highlight as a result'));
    case 'image': {
      const size = h('select', {}, h('option', { value: 'full' }, 'Full width'), h('option', { value: 'contained' }, 'Narrow'));
      size.value = b.size || 'full';
      size.addEventListener('change', () => { b.size = size.value; changed(); });
      return box(imageField(b, 'src', 'Image or video', { folder, altKey: 'alt', video: true }), row(text(b, 'caption', 'Caption (optional)', { onInput: retitle }), field('Width', size)));
    }
    case 'images':
      b.items ||= [];
      return box(
        b.items.map((it, i) => h('div', { style: { display: 'grid', gap: '8px' } },
          imageField(it, 'src', `Image ${i + 1}`, { folder, altKey: 'alt' }),
          b.items.length > 1 ? h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small ghost danger', onclick: () => { b.items.splice(i, 1); changed({ structure: true }); } }, `Remove image ${i + 1}`)) : null)),
        b.items.length < 3 ? h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { b.items.push({ src: '', alt: '' }); changed({ structure: true }); } }, '+ Add image')) : null,
        text(b, 'caption', 'Caption (optional)'));
    case 'metrics':
      b.items ||= [];
      return box(
        b.items.map((m, i) => h('div', { class: 'row', style: { '--cols': 3, gridTemplateColumns: '1fr 2fr auto', alignItems: 'end' } },
          text(m, 'value', i ? '' : 'Number', { placeholder: '+12%', onInput: retitle }),
          text(m, 'label', i ? '' : 'What it means', { placeholder: '7-day return rate' }),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove number', onclick: () => { b.items.splice(i, 1); changed({ structure: true }); } }, '✕'))),
        b.items.length < 4 ? h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { b.items.push({ value: '', label: '' }); changed({ structure: true }); } }, '+ Add number')) : null);
    case 'quote':
      return box(text(b, 'text', 'Quote', { multiline: true }), row(text(b, 'author', 'Name', { onInput: retitle }), text(b, 'role', 'Role')));
    case 'prototype':
      return protoEditor(b, retitle, folder);
    case 'gallery':
      return galleryEditor(b, retitle, folder);
    default:
      return box(h('p', { class: 'hint' }, `Unknown block type "${b.type}".`));
  }
}

/* Gallery: many images and videos, drag to reorder, wide tiles, grid or masonry. */
function galleryEditor(b, retitle, folder) {
  b.items ||= [];
  const layout = h('select', {}, h('option', { value: 'grid' }, 'Grid (tidy tiles)'), h('option', { value: 'masonry' }, 'Masonry (keeps each shape)'));
  layout.value = b.layout || 'grid';
  layout.addEventListener('change', () => { b.layout = layout.value; changed(); });
  const many = h('input', { type: 'file', multiple: true, accept: 'image/*,video/mp4,video/webm,video/quicktime', hidden: true });
  const addFiles = async (files) => {
    const list = [...files].filter((f) => f.type.startsWith('image/') || isVideoFile(f));
    if (!list.length) return toast('Please choose images or MP4/WebM videos.', 'error');
    let skipped = 0;
    toast(`Adding ${list.length} file${list.length > 1 ? 's' : ''}…`);
    for (const f of list) {
      if (isVideoFile(f) && f.size > VIDEO_MAX_MB * 1e6) { skipped++; continue; }
      try { b.items.push({ src: await addUpload(f, folder), alt: '', caption: '', wide: false }); } catch { skipped++; }
    }
    changed({ structure: true });
    if (skipped) toast(`${skipped} file${skipped > 1 ? 's were' : ' was'} skipped (too large or unreadable).`, 'error');
  };
  many.addEventListener('change', () => addFiles(many.files));
  const drop = h('div', { class: 'gal-drop', tabindex: 0, role: 'button' }, h('b', {}, 'Drop images or videos here'), h('small', {}, `or click to choose several at once. Videos up to ${VIDEO_MAX_MB} MB.`));
  drop.addEventListener('click', () => many.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); many.click(); } });
  drop.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); drop.classList.add('drag'); } });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('drag'); addFiles(e.dataTransfer.files); });
  return h('div', { style: { display: 'grid', gap: '12px' } },
    row(text(b, 'title', 'Title (optional)', { onInput: retitle, placeholder: 'Gallery' }), field('Layout', layout)),
    listEditor(b.items, {
      kindOf: (x) => (isVideoPath(x.src) ? 'Video' : 'Image'),
      titleOf: (x) => x.caption || x.alt || '',
      empty: 'No items yet. Drop files below.',
      renderItem: (x) => h('div', { style: { display: 'grid', gap: '10px' } },
        imageField(x, 'src', 'File', { folder, altKey: 'alt', video: true }),
        row(text(x, 'caption', 'Caption (shown when opened)'), h('div', { class: 'field' }, h('span', {}, 'Size'), toggle(x, 'wide', 'Big tile (2× wide)')))),
    }),
    drop, many,
    text(b, 'caption', 'Caption under the gallery (optional)'));
}

/* Prototype: screens + tap areas drawn by dragging on the screen image. */
function protoEditor(b, retitle, folder) {
  b.screens ||= [];
  const dev = h('select', {}, h('option', { value: 'phone' }, 'Phone'), h('option', { value: 'desktop' }, 'Desktop / browser'));
  dev.value = b.device || 'phone';
  dev.addEventListener('change', () => { b.device = dev.value; changed(); });
  const targets = (i) => [['next', 'Next screen'], ['back', 'Previous screen'], ...b.screens.map((_, j) => [String(j + 1), `Screen ${j + 1}`]).filter(([v]) => v !== String(i + 1))];
  const r1 = (n) => Math.round(n * 10) / 10;
  const screen = (sc, i) => {
    sc.hotspots ||= [];
    const stage = h('div', { class: 'proto-ed-stage' + (b.device === 'desktop' ? ' is-desktop' : '') });
    if (sc.src) {
      stage.append(h('img', { src: srcOf(sc.src), alt: '', draggable: false }));
      sc.hotspots.forEach((hs, k) => stage.append(h('div', { class: 'proto-ed-hot', style: { left: hs.x + '%', top: hs.y + '%', width: hs.w + '%', height: hs.h + '%' } }, String(k + 1))));
      let start = null, box = null;
      const pt = (e) => { const r = stage.getBoundingClientRect(); return { x: Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100)), y: Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100)) }; };
      stage.addEventListener('pointerdown', (e) => {
        e.preventDefault(); stage.setPointerCapture(e.pointerId);
        start = pt(e); box = h('div', { class: 'proto-ed-hot is-new' }); stage.append(box);
      });
      stage.addEventListener('pointermove', (e) => {
        if (!start) return; const p = pt(e);
        Object.assign(box.style, { left: Math.min(p.x, start.x) + '%', top: Math.min(p.y, start.y) + '%', width: Math.abs(p.x - start.x) + '%', height: Math.abs(p.y - start.y) + '%' });
      });
      stage.addEventListener('pointerup', (e) => {
        if (!start) return; const p = pt(e);
        const hs = { x: r1(Math.min(p.x, start.x)), y: r1(Math.min(p.y, start.y)), w: r1(Math.abs(p.x - start.x)), h: r1(Math.abs(p.y - start.y)), to: 'next', label: '' };
        start = null;
        if (hs.w < 2 || hs.h < 1) { box.remove(); return; }
        sc.hotspots.push(hs); changed({ structure: true });
      });
    } else stage.append(h('p', { class: 'hint' }, 'Upload the screen first, then drag on it to draw tap areas.'));
    const hots = sc.hotspots.map((hs, k) => {
      const sel = h('select', {}, targets(i).map(([v, l]) => h('option', { value: v }, l)));
      sel.value = String(hs.to || 'next');
      sel.addEventListener('change', () => { hs.to = sel.value; changed(); });
      return h('div', { class: 'proto-ed-row' },
        h('span', { class: 'proto-ed-num' }, String(k + 1)),
        field('Goes to', sel),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove tap area ${k + 1}`, onclick: () => { sc.hotspots.splice(k, 1); changed({ structure: true }); } }, '✕'),
        text(hs, 'label', 'Button name, read aloud by screen readers', { placeholder: 'Continue' }));
    });
    return h('div', { class: 'proto-ed-screen' },
      h('div', { class: 'proto-ed-head' }, h('strong', {}, `Screen ${i + 1}`),
        h('div', { class: 'btns' },
          i > 0 ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => { b.screens.splice(i - 1, 0, b.screens.splice(i, 1)[0]); changed({ structure: true }); } }, '↑') : null,
          i < b.screens.length - 1 ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => { b.screens.splice(i + 1, 0, b.screens.splice(i, 1)[0]); changed({ structure: true }); } }, '↓') : null,
          h('button', { type: 'button', class: 'btn small ghost danger', onclick: () => { b.screens.splice(i, 1); changed({ structure: true }); } }, 'Remove'))),
      imageField(sc, 'src', 'Screen image', { folder, altKey: 'alt', hint: 'Export at 2x as PNG. Keep every screen the same size.' }),
      h('div', { class: 'proto-ed-body' }, stage,
        h('div', { style: { display: 'grid', gap: '10px', alignContent: 'start' } },
          sc.src ? h('p', { class: 'hint' }, sc.hotspots.length ? 'Drag on the screen to add another tap area.' : 'No tap areas yet: tapping anywhere goes to the next screen. Drag on the screen to draw one.') : null,
          hots)));
  };
  return h('div', { style: { display: 'grid', gap: '14px' } },
    row(field('Frame', dev), text(b, 'caption', 'Caption (optional)', { onInput: retitle })),
    b.screens.map(screen),
    h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small', onclick: () => { b.screens.push({ src: '', alt: '', hotspots: [] }); changed({ structure: true }); } }, '+ Add screen')));
}

function viewCase() {
  const i = view.index;
  const cs = data.caseStudies[i];
  if (!cs) { go({ kind: 'cases' }); return []; }
  cs.blocks ||= [];
  const folder = () => slugify(cs.slug) || 'case';
  const slugField = text(cs, 'slug', 'URL', {
    hint: 'yoursite.com/work/…',
    onInput: (v, el) => { autoSlug.delete(cs); validateSlug(el, v); },
  });
  const slugInput = $('input', slugField);
  validateSlug(slugInput, cs.slug);
  const titleField = text(cs, 'title', 'Title', {
    onInput: (v) => {
      $('#title').textContent = v || 'Untitled';
      if (autoSlug.has(cs)) { cs.slug = slugify(v) || cs.slug; slugInput.value = cs.slug; validateSlug(slugInput, cs.slug); }
    },
  });
  const addBtns = h('div', { class: 'add-row' }, h('span', { class: 'hint' }, 'Add block:'),
    Object.entries(BLOCKS).map(([k, v]) => h('button', { type: 'button', class: 'btn small', onclick: () => { cs.blocks.push(v.make()); changed({ structure: true }); requestAnimationFrame(() => $('#editor').scrollTo({ top: 1e6, behavior: 'smooth' })); } }, v.label)));
  return [
    draftBanner(),
    card(null, null,
      h('div', { class: 'card-head' },
        toggle(cs, 'published', 'Published on the site', () => refreshNavSoon()),
        listedToggle(cs),
        h('a', { class: 'btn small ghost', href: `../work/${cs.slug}/`, target: '_blank', rel: 'noopener' }, 'Open live page ↗')),
      titleField,
      text(cs, 'subtitle', 'Subtitle', { multiline: true, hint: 'One sentence under the title' }),
      row(slugField, commaList(cs, 'tags', 'Tags', 'Comma-separated'))),
    card('Cover & card', 'The cover is used on the homepage card (4:3) and at the top of the case study (16:9).',
      imageField(cs, 'cover', 'Cover image', { folder: folder(), altKey: 'coverAlt' }),
      text(cs, 'summary', 'Summary', { multiline: true, hint: 'Intro paragraph next to the project details' })),
    card('Project details', null,
      row(text(cs, 'company', 'Company'), text(cs, 'year', 'Year', { placeholder: '2025' })),
      row(text(cs, 'duration', 'Duration & dates', { placeholder: '6 months, Jan – Jun 2026' }), text(cs, 'role', 'My role')),
      text(cs, 'team', 'Team')),
    card('Content', 'Blocks appear in this order. Drag ⠿ to reorder, or click any block in the preview to jump to it here.',
      h('div', { class: 'add-row' },
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => { cs.blocks.forEach((b) => collapsed.add(b)); renderEditor(); } }, 'Collapse all'),
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => { cs.blocks.forEach((b) => collapsed.delete(b)); renderEditor(); } }, 'Expand all')),
      listEditor(cs.blocks, {
        anchor: 'block',
        kindOf: (b) => BLOCKS[b.type]?.label || b.type,
        titleOf: blockTitle,
        extraHead: (b, j) => h('span', { class: 'head-tools' }, turnInto(cs.blocks, j), insertBelow(cs.blocks, j)),
        renderItem: (b, retitle) => renderBlock(b, retitle, folder()),
        empty: 'No content yet. Add a block below.',
      }),
      addBtns),
    card('Danger zone', null,
      h('div', { class: 'add-row' },
        h('button', { type: 'button', class: 'btn small', onclick: () => { const c = clone(cs); c.slug = `${cs.slug}-copy`; c.title += ' (copy)'; c.published = false; data.caseStudies.splice(i + 1, 0, c); changed(); go({ kind: 'case', index: i + 1 }); } }, 'Duplicate'),
        h('button', { type: 'button', class: 'btn small danger', onclick: () => { if (confirm(`Delete "${cs.title}"? This removes it from the site when you publish.`)) { data.caseStudies.splice(i, 1); changed(); go({ kind: 'cases' }); } } }, 'Delete case study'))),
  ];
}

function listedToggle(cs) {
  const input = h('input', { type: 'checkbox' });
  input.checked = cs.listed !== false;
  input.addEventListener('change', () => { if (input.checked) delete cs.listed; else cs.listed = false; changed(); });
  return h('label', { class: 'toggle', title: 'Off: the page exists but is only reachable from a link, e.g. “Working on”' }, input, 'Shown in the work grid');
}

function validateSlug(input, v) {
  const fieldEl = input.closest('.field');
  fieldEl.querySelector('.err')?.remove();
  let msg = '';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v || '')) msg = 'Use lowercase letters, numbers and dashes only.';
  else if (data.caseStudies.filter((c) => c.slug === v).length > 1) msg = 'Another case study already uses this URL.';
  fieldEl.classList.toggle('invalid', !!msg);
  if (msg) fieldEl.append(h('span', { class: 'err' }, msg));
}

function viewLegal() {
  data.legal ||= { imprint: '', privacy: '' };
  return [
    draftBanner(),
    card('Imprint', 'German law requires your name and a postal address on most websites.', text(data.legal, 'imprint', 'Text', { multiline: true, tall: true })),
    card('Privacy', null, text(data.legal, 'privacy', 'Text', { multiline: true, tall: true })),
  ];
}

function viewSettings() {
  const c = getConn() || { owner: '', repo: '', branch: 'main', token: '' };
  const form = { ...c };
  const test = async () => {
    const conn = { owner: form.owner.trim(), repo: form.repo.trim(), branch: (form.branch || 'main').trim(), token: form.token.trim() };
    if (!conn.owner || !conn.repo || !conn.token) return toast('Fill in owner, repository and token.', 'error');
    try {
      const repo = await gh('', { conn });
      if (repo.permissions && !repo.permissions.push) throw new Error('This token can read but not write to the repository.');
      await gh(`/git/ref/heads/${encodeURIComponent(conn.branch)}`, { conn });
      localStorage.setItem(LS_CONN, JSON.stringify(conn));
      toast('Connected. You can publish now.');
      if (!dirty && !uploads.size) { const r = await fetchRemote(); data = r.data; baseSha = r.sha; }
      renderAll();
    } catch (e) { toast(e.message, 'error'); }
  };
  const fileIn = h('input', { type: 'file', accept: 'application/json', hidden: true });
  fileIn.addEventListener('change', async () => {
    try { const j = JSON.parse(await fileIn.files[0].text()); if (!j.settings || !j.caseStudies) throw new Error('Not a portfolio content file.'); data = j; changed(); renderAll(); toast('Imported. Review, then publish.'); }
    catch (e) { toast('Import failed: ' + e.message, 'error'); }
  });
  return [
    card('Connect to GitHub', 'Publishing saves your changes to the site’s GitHub repository. Your host then rebuilds the site, usually within a minute.',
      getConn() ? h('div', { class: 'banner info' }, h('span', {}, `Connected to ${c.owner}/${c.repo} (${c.branch}).`),
        h('button', { type: 'button', class: 'btn small', onclick: () => { localStorage.removeItem(LS_CONN); renderAll(); toast('Disconnected on this browser.'); } }, 'Disconnect')) : null,
      row(text(form, 'owner', 'GitHub username or organisation', { silent: true }), text(form, 'repo', 'Repository name', { silent: true })),
      row(text(form, 'branch', 'Branch', { placeholder: 'main', silent: true }), text(form, 'token', 'Access token', { type: 'password', placeholder: 'github_pat_…', silent: true })),
      h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn primary small', onclick: test }, getConn() ? 'Update connection' : 'Connect')),
      h('ol', { class: 'steps' },
        h('li', {}, 'On GitHub, open Settings → Developer settings → Fine-grained tokens → Generate new token.'),
        h('li', {}, 'Repository access: Only select repositories → pick this site’s repository.'),
        h('li', {}, 'Permissions: Contents → Read and write. Nothing else is needed.'),
        h('li', {}, 'Paste the token here. It is stored only in this browser, so do this once per device.'))),
    card('Backup', 'Download all your content as one file, or restore a backup.',
      h('div', { class: 'add-row' },
        h('button', { type: 'button', class: 'btn small', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: `portfolio-content-${new Date().toISOString().slice(0, 10)}.json` }); a.click(); } }, 'Download backup'),
        h('button', { type: 'button', class: 'btn small', onclick: () => fileIn.click() }, 'Restore from file'),
        fileIn),
      dirty || uploads.size ? h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn small danger', onclick: discardDraft }, 'Discard all unpublished changes')) : null),
  ];
}

/* ---------- Navigation & rendering ---------- */
function go(v) {
  view = v;
  $('#side').classList.remove('open');
  renderAll();
  $('#editor').scrollTo({ top: 0 });
}

function renderNav() {
  const nav = $('#nav');
  const item = (label, v, extra = {}) => {
    const cur = view.kind === v.kind && (v.index == null || v.index === view.index);
    return h('button', { type: 'button', class: 'nav-item ' + (extra.cls || ''), 'aria-current': cur ? 'true' : 'false', onclick: () => go(v) }, extra.thumb, h('span', { class: 't' }, label), extra.badge);
  };
  nav.replaceChildren(...[
    h('div', { class: 'nav-label' }, 'Pages'),
    item('Home & profile', { kind: 'profile' }),
    item('About', { kind: 'about' }),
    item('Imprint & privacy', { kind: 'legal' }),
    h('div', { class: 'nav-label' }, 'Case studies'),
    item('All case studies', { kind: 'cases' }),
    data.caseStudies.map((c, i) => item(c.title || 'Untitled', { kind: 'case', index: i }, {
      thumb: h('span', { class: 'thumb', style: { backgroundImage: c.cover ? `url("${srcOf(c.cover)}")` : '' } }),
      badge: c.published === false ? h('span', { class: 'draft' }, 'Draft') : null,
    })),
    h('button', { type: 'button', class: 'nav-item nav-add', onclick: newCase }, h('span', { class: 't' }, '+ New case study')),
  ].flat());
  const c = getConn();
  $('#conn').replaceChildren(
    h('div', {}, h('span', { class: 'conn-dot' + (c || localMode ? ' ok' : '') }), localMode ? 'Offline mode: saves to this computer' : c ? `${c.owner}/${c.repo}` : 'Not connected to GitHub'),
    h('button', { type: 'button', class: 'linkish', onclick: () => go({ kind: 'settings' }) }, c ? 'Publishing settings' : 'Set up publishing'));
}
const refreshNavSoon = debounce(renderNav, 300);

function renderEditor() {
  const ed = $('#editor');
  const y = ed.scrollTop;
  const v = VIEWS[view.kind];
  const kids = v.render().filter(Boolean);
  ed.replaceChildren(h('div', { class: 'editor-inner' }, kids));
  ed.scrollTop = y;
  $('#title').textContent = view.kind === 'case' ? data.caseStudies[view.index]?.title || 'Untitled' : v.title;
}

function renderAll() {
  renderNav();
  renderEditor();
  updateStatus();
  schedulePreview(true);
}

/* ---------- Preview ---------- */
let device = 'desktop';
function previewHtml() {
  const opts = { root: '../', preview: true, editable: true, resolve: (p) => uploads.get(p)?.url };
  switch (view.kind) {
    case 'about': return renderAbout(data, opts);
    case 'legal': return renderLegal(data, 'imprint', opts);
    case 'case': { const cs = data.caseStudies[view.index]; return cs ? renderCase(data, cs, opts) : renderHome(data, opts); }
    default: return renderHome(data, opts);
  }
}
let lastKey = '';
function drawPreview(force) {
  const frame = $('#frame');
  const key = view.kind + ':' + (view.index ?? '');
  const doc = frame.contentDocument;
  const keep = !force && key === lastKey && doc ? doc.scrollingElement?.scrollTop || 0 : 0;
  lastKey = key;
  doc.open();
  doc.write(previewHtml());
  doc.close();
  const restore = () => { frame.contentDocument.scrollingElement && (frame.contentDocument.scrollingElement.scrollTop = keep); };
  frame.contentWindow.addEventListener('load', restore, { once: true });
  requestAnimationFrame(restore);
  const st = frame.contentDocument.createElement('style');
  st.textContent = '[data-edit-block]{position:relative;transition:outline-color .15s}[data-edit-block]:hover{outline:2px dashed #ff5a1f;outline-offset:8px;border-radius:4px;cursor:pointer}[data-edit-block]:hover::after{content:"Edit";position:absolute;top:-14px;right:0;transform:translateY(-100%);font:600 11px/1 system-ui;background:#ff5a1f;color:#fff;padding:4px 7px;border-radius:6px;pointer-events:none}';
  frame.contentDocument.head?.append(st);
  frame.contentDocument.addEventListener('click', (e) => {
    const blk = e.target.closest('[data-edit-block]');
    if (blk && view.kind === 'case' && !e.target.closest('a')) {
      e.preventDefault(); e.stopPropagation();
      return focusBlock(+blk.dataset.editBlock);
    }
    const a = e.target.closest('a');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) return;
    e.preventDefault();
    const m = href.match(/work\/([^/]+)\//);
    if (m) { const i = data.caseStudies.findIndex((c) => c.slug === m[1]); if (i > -1) return go({ kind: 'case', index: i }); }
    if (/about\//.test(href)) return go({ kind: 'about' });
    if (/imprint\/|privacy\//.test(href)) return go({ kind: 'legal' });
    if (/^\.\.\/(index\.html)?(#.*)?$/.test(href)) return go({ kind: 'profile' });
  }, true);
}
function focusBlock(i) {
  const b = data.caseStudies[view.index]?.blocks?.[i];
  if (!b) return;
  if (collapsed.has(b)) { collapsed.delete(b); renderEditor(); }
  const el = document.querySelector(`.item[data-anchor="block"][data-idx="${i}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  el.querySelector('input,textarea,select:not(.turn-into)')?.focus({ preventScroll: true });
}
const previewSoon = debounce(() => drawPreview(false), 250);
function schedulePreview(force) { if (force) drawPreview(true); else previewSoon(); }

function fitPreview() {
  const stage = $('#stage'), frame = $('#frame');
  const w = device === 'mobile' ? 390 : 1280;
  const avail = stage.clientWidth - (device === 'mobile' ? 32 : 0);
  const scale = Math.min(1, avail / w);
  frame.style.width = w + 'px';
  frame.style.height = (stage.clientHeight - (device === 'mobile' ? 32 : 0)) / scale + 'px';
  frame.style.transform = `translateX(-50%) scale(${scale})`;
  frame.style.top = device === 'mobile' ? '16px' : '0';
  frame.style.borderRadius = device === 'mobile' ? '22px' : '0';
}

/* ---------- Publish ---------- */
function validate() {
  const slugs = new Set();
  for (const [i, c] of data.caseStudies.entries()) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.slug || '') || slugs.has(c.slug)) {
      go({ kind: 'case', index: i });
      throw new Error(`“${c.title}” needs a unique URL made of lowercase letters, numbers and dashes.`);
    }
    slugs.add(c.slug);
  }
}

async function saveLocal() {
  const btn = $('#publishBtn');
  try {
    validate();
    btn.disabled = true;
    btn.textContent = 'Saving…';
    const site = JSON.stringify(data, null, 2) + '\n';
    const files = [];
    for (const [path, u] of uploads) if (site.includes(`"${path}"`)) files.push({ path, b64: await blobToB64(u.blob) });
    const r = await fetch('/__local/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site, files }) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || 'Could not save');
    dirty = false;
    restoredAt = null;
    localStorage.removeItem(LS_DRAFT);
    uploads.clear();
    await idb.clear().catch(() => {});
    renderAll();
    toast(`Saved in your portfolio folder${files.length ? ` with ${files.length} new file${files.length > 1 ? 's' : ''}` : ''}. The local site is rebuilt.`);
  } catch (e) {
    toast(/Failed to fetch/.test(e.message) ? 'The local server is not running. Double-click “Open admin” in your portfolio folder, then press Save again. Your changes are kept.' : e.message, 'error');
  } finally {
    btn.textContent = 'Save';
    updateStatus();
  }
}

async function publish() {
  if (localMode) return saveLocal();
  const conn = getConn();
  if (!conn) { go({ kind: 'settings' }); return toast('Connect to GitHub first, then publish.', 'error'); }
  const btn = $('#publishBtn');
  try {
    validate();
    btn.disabled = true;
    btn.textContent = 'Publishing…';
    const ref = await gh(`/git/ref/heads/${encodeURIComponent(conn.branch)}`);
    const head = ref.object.sha;
    if (baseSha && head !== baseSha) {
      const ok = confirm('The site’s content changed since you started editing (maybe from another device). Publish anyway and replace it with your version?');
      if (!ok) throw new Error('Publishing cancelled.');
    }
    const commit = await gh(`/git/commits/${head}`);
    const json = JSON.stringify(data, null, 2) + '\n';
    const tree = [];
    for (const [path, u] of uploads) {
      if (!json.includes(`"${path}"`)) continue; // uploaded, then removed again
      const blob = await gh('/git/blobs', { method: 'POST', body: { content: await blobToB64(u.blob), encoding: 'base64' } });
      tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    tree.push({ path: 'content/site.json', mode: '100644', type: 'blob', content: json });
    const newTree = await gh('/git/trees', { method: 'POST', body: { base_tree: commit.tree.sha, tree } });
    const newCommit = await gh('/git/commits', { method: 'POST', body: { message: 'Update portfolio content', tree: newTree.sha, parents: [head] } });
    await gh(`/git/refs/heads/${encodeURIComponent(conn.branch)}`, { method: 'PATCH', body: { sha: newCommit.sha } });
    baseSha = newCommit.sha;
    dirty = false;
    restoredAt = null;
    localStorage.removeItem(LS_DRAFT);
    uploads.clear(); // keep object URLs alive for the preview until reload
    await idb.clear().catch(() => {});
    renderAll();
    toast('Published. Your site will update in a minute or two.');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.textContent = 'Publish';
    updateStatus();
  }
}

async function discardDraft() {
  if (!confirm('Discard all unpublished changes and new images? This cannot be undone.')) return;
  localStorage.removeItem(LS_DRAFT);
  for (const p of [...uploads.keys()]) dropUpload(p);
  await idb.clear().catch(() => {});
  dirty = false;
  restoredAt = null;
  await loadFresh();
  renderAll();
  toast('Changes discarded.');
}

async function loadFresh() {
  if (getConn() && !localMode) {
    try { const r = await fetchRemote(); data = r.data; baseSha = r.sha; return; }
    catch (e) { toast(e.message, 'error'); }
  }
  data = await fetchLocal();
  baseSha = null;
}

/* ---------- Boot ---------- */
async function boot() {
  localMode = await fetch('/__local', { cache: 'no-store' }).then((r) => r.ok && r.headers.get('content-type')?.includes('json')).catch(() => false);
  if (localMode) {
    $('#publishBtn').textContent = 'Save';
    $('#publishBtn').title = 'Save into your portfolio folder on this computer (Cmd + S). Works offline.';
    document.body.classList.add('local-mode');
  }
  try {
    for (const [path, blob] of await idb.all()) uploads.set(path, { blob, url: URL.createObjectURL(blob) });
  } catch (e) { console.warn('IndexedDB unavailable', e); }
  const draft = readDraft();
  if (draft?.data) { data = draft.data; baseSha = draft.baseSha || null; dirty = true; restoredAt = draft.savedAt; }
  else await loadFresh();
  data.caseStudies ||= [];
  if (!getConn()) view = { kind: 'profile' };
  renderAll();
  fitPreview();
  if (localMode) toast('Offline mode: you are editing the files on this computer. Press Save (Cmd + S) to write your changes into the folder.');
  else if (!getConn()) toast('Tip: set up publishing (bottom left) to save changes to your live site.');
}

$('#publishBtn').addEventListener('click', publish);
$('#menuBtn').addEventListener('click', () => $('#side').classList.toggle('open'));
$('#previewBtn').addEventListener('click', () => {
  const ws = $('.workspace');
  if (matchMedia('(max-width: 1180px)').matches) ws.classList.add('show-preview');
  else ws.classList.toggle('no-preview');
  drawPreview(true);
  requestAnimationFrame(fitPreview);
});
$('#closePreview').addEventListener('click', () => $('.workspace').classList.remove('show-preview'));
document.querySelectorAll('[data-device]').forEach((b) => b.addEventListener('click', () => {
  device = b.dataset.device;
  document.querySelectorAll('[data-device]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  fitPreview();
}));
new ResizeObserver(fitPreview).observe($('#stage'));
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (!$('#publishBtn').disabled) publish(); }
});

boot().catch((e) => { $('#editor').textContent = 'Could not load content: ' + e.message; });
