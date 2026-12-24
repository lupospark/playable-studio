import { LIMIT, NETWORKS, applyEdits, base64, buildEdited, buildIec, buildVideo, cleanUrl, findImages, findUrls, inlineFiles, repairHead, reportsEnd, safeName, tuck, unzip, zip, zipHtml } from './build.js';
import { testRun } from './check.js';
import { pickColors } from './colors.js';
import { loadApp } from './store.js';
import { variations } from './variations.js';
import { encode, frames, suggestSteps } from './video.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

const card = { url: '', style: 'tap', name: 'Your game', tagline: '', cta: 'Play now', hint: '', rating: 0, bg: '#14213d', accent: '#fca311', icon: '', shots: [] };
const clip = { small: null, blob: null, start: 0, end: 0, steps: [], on: 0 };
const edit = { undo: [], source: '', images: new Map() };
let tab = 'video', busy = false;
let net = 'applovin'; // the network shown in the preview: the one ticked last
const ticked = () => [...document.querySelectorAll('#networks input:checked')].map((i) => i.value);

function status(text, bad = false) {
  $('status').textContent = text; $('status').classList.toggle('bad', bad);
  const percent = text.match(/(\d+)%/)?.[1];
  $('progress').hidden = !percent; $('progress').value = percent || 0;
}
const guard = (fn) => async (...args) => { try { await fn(...args); } catch (e) { status(e.message, true); } };
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;
const readable = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * .299 + g * .587 + b * .114 > 150 ? '#111111' : '#ffffff';
};
const readData = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('This file could not be read.')); r.readAsDataURL(blob); });

async function image(src) {
  const img = new Image();
  img.src = src;
  try { await img.decode(); } catch { throw new Error('This image could not be read.'); }
  return img;
}
function draw(img, w, h, type, contain) {
  const c = el('canvas', { width: w, height: h });
  const k = contain ? Math.min(w / img.naturalWidth, h / img.naturalHeight) : w / img.naturalWidth;
  const dw = img.naturalWidth * k, dh = contain ? img.naturalHeight * k : h;
  c.getContext('2d').drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return c.toDataURL(type, .82);
}
async function shrink(src, max, type) {
  const img = await image(src);
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  return draw(img, Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k), type);
}

/* ---------- output ---------- */
// "version" is one entry of variations(): the original with one thing changed.
const finalCard = (url, version) => { const c = { ...card, ...version?.card }; return { ...c, url, rating: Number(c.rating) || 0, fg: readable(c.bg), ctaFg: readable(c.accent) }; };
const editOptions = (url, version) => ({ url, images: edit.images, card: finalCard(url, version), trigger: $('trigger').value, seconds: Number($('seconds').value) || 20 });

function previewHtml() {
  let url = '';
  try { url = cleanUrl(card.url); } catch {}
  if (tab === 'iec') return buildIec(net, finalCard(url, viewing));
  if (tab === 'edit') return edit.source && buildEdited(net, edit.source, editOptions(url, viewing));
  const cut = { ...clip, ...viewing?.clip };
  return clip.blob && buildVideo(net, { video: '', start: cut.start, end: cut.end, steps: cut.steps }, finalCard(url, viewing));
}

// The preview is sandboxed, so storage is faked and store clicks are reported here instead of opening.
const stub = () => `<script>(function(){try{localStorage}catch(e){['localStorage','sessionStorage'].forEach(function(n){var d={};Object.defineProperty(window,n,{value:{getItem:function(k){return k in d?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}}}})})}
window.open=function(u){parent.postMessage({store:String(u||'')},'*');return null};${net === 'mintegral' ? `window.install=function(){parent.postMessage({store:'the store page set in your Mintegral campaign'},'*')};window.gameEnd=function(){};window.gameReady=function(){setTimeout(function(){window.gameStart&&window.gameStart()})}` : ''}})()</script>`;

let timer, testing = false, viewing = null;
function refresh() { clearTimeout(timer); timer = setTimeout(render, 250); }
function render() {
  if (testing) return; // the preview is busy running a check and is redrawn afterwards
  syncVersions();
  const html = previewHtml();
  $('empty').hidden = !!html;
  $('empty').textContent = tab === 'video' ? 'Choose a gameplay video to see the playable here.' : 'Choose a playable to see it here.';
  $('export').disabled = busy || !html || !ticked().length;
  const frame = $('preview');
  if (!html) { frame.srcdoc = ''; status(''); return; }
  frame.onload = () => { if (tab === 'video' && clip.blob) frame.contentWindow.postMessage(clip.blob, '*'); };
  frame.srcdoc = html.replace(/<head[^>]*>|$/i, (m) => m + stub());
  if (!busy) status(!ticked().length ? 'Tick at least one ad network to export.' : `Preview: ${NETWORKS[net]}${viewing ? `, ${viewing.label}` : ''}. ${tab === 'video' ? 'The clip is compressed when you export.' : `Size: ${mb(new Blob([html]).size)}`}`);
}
addEventListener('message', (e) => {
  if (e.source === $('preview').contentWindow && typeof e.data?.store === 'string') status(e.data.store ? `Button works. It opens: ${e.data.store}` : 'Button works, but the store link is missing.', !e.data.store);
});

async function smallClip(room, { start, end }) {
  const key = `${start}-${end}`;
  if (clip.small?.key !== key || clip.small.source !== clip.blob || clip.small.blob.size > room) {
    const blob = await encode(clip.blob, start, end, room, (p) => status(`Compressing in real time, keep this tab open: ${Math.round(p * 100)}%`));
    clip.small = { key, source: clip.blob, blob };
  }
  return clip.small.blob;
}

async function makeFile(to, from, url, version) {
  const look = finalCard(url, version);
  let html, webm = false;
  if (from === 'iec') html = buildIec(to, look);
  else if (from === 'edit') html = buildEdited(to, edit.source, editOptions(url, version));
  else {
    const cut = { ...clip, ...version?.clip };
    const cfg = { start: 0, end: cut.end - cut.start, steps: structuredClone(cut.steps) };
    const small = await smallClip((LIMIT - new Blob([buildVideo(to, { video: '', ...cfg }, look)]).size) * .73, cut);
    webm = !small.type.includes('mp4');
    html = buildVideo(to, { video: `data:${small.type};base64,${base64(new Uint8Array(await small.arrayBuffer()))}`, ...cfg }, look);
  }
  const name = `${safeName(look.name)}_${from}_${to}${version ? `_${version.id}` : ''}`;
  const file = to === 'mintegral' ? await zipHtml(name, html) : new Blob([html], { type: 'text/html' });
  return { html, file, name, webm };
}

function save(file, name) {
  const link = el('a', { href: URL.createObjectURL(file), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

async function exportFor(to, from, url) {
  const { file, name, webm } = await makeFile(to, from, url);
  save(file, `${name}.${to === 'mintegral' ? 'zip' : 'html'}`);
  return { text: `${NETWORKS[to]} ${mb(file.size)}`, big: file.size > LIMIT, webm };
}

function storeLink(nets, from) {
  const keeps = from === 'edit' && $('trigger').value === 'none';
  // Mintegral takes the store link from the campaign. A blank link is also fine when the uploaded playable keeps its own.
  const optional = keeps || nets.every((n) => n === 'mintegral');
  const url = optional && !card.url ? '' : cleanUrl(card.url);
  if (nets.includes('mintegral') && keeps && !/gameEnd/.test(edit.source)) {
    throw new Error('This playable never reports its end, which Mintegral requires. Choose a new end card with a set time, or untick Mintegral.');
  }
  return url;
}

$('export').onclick = guard(async () => {
  clearTimeout(timer); render(); // apply edits still waiting, so they cannot overwrite the result message
  const nets = ticked(), from = tab;
  const url = storeLink(nets, from);
  busy = true; $('export').disabled = true;
  try {
    const done = [];
    for (const n of nets) {
      done.push(await exportFor(n, from, url));
      await new Promise((r) => setTimeout(r, 300)); // browsers drop downloads that start at the same instant
    }
    const big = done.some((d) => d.big), webm = done.some((d) => d.webm);
    status(`Exported: ${done.map((d) => d.text + (d.big ? ' (over the 5 MB limit)' : '')).join(', ')}.${big ? ' Use a shorter clip or smaller images.' : ''}${webm ? ' This browser made a WebM video, which may not play on iPhones. Export from current Chrome or Safari.' : ''}`, big || webm);
  } finally { busy = false; $('export').disabled = !ticked().length; }
});

$('networks').append(...Object.entries(NETWORKS).map(([value, text]) => el('label', {}, el('input', {
  type: 'checkbox', value, checked: value === net,
  onchange: (e) => { net = e.target.checked ? value : ticked().includes(net) ? net : ticked()[0] || net; syncEdit(); render(); },
}), text)));

/* ---------- tabs ---------- */
function show(name) {
  if (tab !== name) viewing = null;
  tab = name;
  document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === name));
  document.querySelectorAll('[data-for]').forEach((s) => { s.hidden = s.dataset.for !== name; });
  syncEdit();
  render();
}
document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => show(b.dataset.tab); });
for (const id of ['videoFile', 'playableFile']) $(id).addEventListener('change', (e) => { if (e.target.files[0]) e.target.parentElement.querySelector('span').textContent = e.target.files[0].name; });
addEventListener('dragover', () => document.body.classList.add('dragging'));
for (const type of ['dragleave', 'drop']) addEventListener(type, () => document.body.classList.remove('dragging'));
$('replay').onclick = render;
$('rotate').onclick = () => { $('phone').classList.toggle('wide'); render(); };

/* ---------- end card ---------- */
const fields = [...document.querySelectorAll('#cardForm [name]')];
function syncCard() {
  fields.forEach((f) => { f.value = card[f.name]; });
  $('shots').replaceChildren(...card.shots.map((src, i) => el('button', { type: 'button', title: 'Remove', ariaLabel: `Remove screenshot ${i + 1}`, onclick: () => { card.shots.splice(i, 1); syncCard(); refresh(); } }, el('img', { src, alt: '' }))));
}
const chosen = new Set(); // colours picked by hand are never replaced
fields.forEach((f) => { f.oninput = () => { card[f.name] = f.value; if (f.type === 'color') chosen.add(f.name); refresh(); }; });
let creative = []; // small pictures of the last video or playable that was opened
async function pixels(src) {
  const img = await image(src);
  const c = el('canvas', { width: 64, height: 64 }), g = c.getContext('2d');
  g.drawImage(img, 0, 0, 64, 64);
  return g.getImageData(0, 0, 64, 64).data;
}
const stills = async (blob, start, end) => (await frames(blob, start, end, 6, 96)).map(({ canvas: c }) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
const allPixels = async (list) => (await Promise.allSettled(list.map(pixels))).flatMap((r) => r.value ? [r.value] : []);
async function matchColors() {
  const colors = pickColors(creative, await allPixels([card.icon, ...card.shots].filter(Boolean)));
  for (const k in colors) if (!chosen.has(k)) card[k] = colors[k];
  syncCard();
}
// The pictures in a playable, or stills of the video it plays.
async function playableArt(source) {
  const clipUrl = source.match(/data:video\/[^"'`\s]+/)?.[0];
  if (!clipUrl) return allPixels(findImages(source));
  const blob = await (await fetch(clipUrl)).blob();
  const v = el('video', { src: URL.createObjectURL(blob) });
  await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = no; });
  URL.revokeObjectURL(v.src);
  return stills(blob, 0, Number.isFinite(v.duration) ? v.duration : 5);
}
$('loadForm').onsubmit = guard(async (e) => {
  e.preventDefault();
  const button = e.submitter || e.target.querySelector('button');
  button.disabled = true; status('Loading the app…');
  try {
    const app = await loadApp($('appUrl').value);
    const icon = app.icon ? await shrink(await readData(app.icon), 256, 'image/png') : '';
    const shots = await Promise.all(app.shots.map(async (s) => shrink(await readData(s), 900, 'image/jpeg')));
    Object.assign(card, { name: app.name, tagline: app.tagline, rating: app.rating, url: app.url, icon, shots });
    await matchColors(); render();
  } finally { button.disabled = false; }
});
$('iconFile').onchange = guard(async (e) => { if (!e.target.files[0]) return; card.icon = await shrink(await readData(e.target.files[0]), 256, 'image/png'); await matchColors(); refresh(); });
$('shotFiles').onchange = guard(async (e) => {
  for (const f of e.target.files) card.shots.push(await shrink(await readData(f), 900, 'image/jpeg'));
  e.target.value = ''; await matchColors(); refresh();
});

/* ---------- edit a playable ---------- */
function syncEdit() {
  const mode = $('trigger').value;
  $('secondsRow').hidden = mode !== 'time';
  $('autoNote').hidden = mode !== 'auto';
  $('mintNote').hidden = !ticked().includes('mintegral');
  $('cardFields').hidden = tab === 'edit' && mode === 'none';
}
$('trigger').onchange = () => { syncEdit(); refresh(); };
$('seconds').oninput = refresh;
$('playableFile').onchange = guard(async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  edit.undo = [];
  setPlayable(/\.zip$/i.test(file.name) ? inlineFiles(await unzip(await file.arrayBuffer())) : await file.text());
  creative = await playableArt(edit.source).catch(() => []); // no colours to read is fine
  await matchColors(); render();
});

// changed: the same playable after an AI edit, so the chosen end card timing stays.
function setPlayable(source, changed = false) {
  edit.source = source;
  edit.images.clear();
  if (!changed) $('trigger').value = reportsEnd(edit.source) ? 'auto' : 'time';
  syncEdit();
  const urls = findUrls(edit.source);
  $('found').textContent = urls.length ? `Store links found: ${urls.join(', ')}` : 'No readable store link was found. The new link is still applied when the player clicks through.';
  $('editTools').hidden = false;
  $('undo').hidden = !edit.undo.length;
  const images = findImages(edit.source);
  $('imagesBox').hidden = !images.length;
  $('images').replaceChildren(...images.map((src, i) => {
    const img = el('img', { src, alt: `Image ${i + 1}` });
    const input = el('input', { type: 'file', accept: 'image/*', ariaLabel: `Replace image ${i + 1}` });
    input.onchange = guard(async () => {
      if (!input.files[0]) return;
      const [old, fresh] = await Promise.all([image(src), readData(input.files[0]).then(image)]);
      const type = src.slice(5, src.indexOf(';'));
      img.src = draw(fresh, old.naturalWidth, old.naturalHeight, type === 'image/svg+xml' ? 'image/png' : type, true);
      edit.images.set(src, img.src);
      refresh();
    });
    return el('label', {}, img, input);
  }));
  render();
}

/* ---------- gameplay video ---------- */
const video = $('video');
function syncSteps() {
  $('clip').textContent = `Clip: ${clip.start.toFixed(1)}s to ${clip.end.toFixed(1)}s (${(clip.end - clip.start).toFixed(1)}s). The end card follows.`;
  $('steps').replaceChildren(...clip.steps.map((s, i) => {
    const time = el('button', { type: 'button', textContent: `${s.t.toFixed(1)}s`, ariaLabel: `Go to interaction at ${s.t.toFixed(1)} seconds`, onclick: () => { select(i); video.pause(); video.currentTime = clip.start + s.t; } });
    const type = el('select', { ariaLabel: 'Interaction type', onchange: (e) => { s.type = e.target.value; refresh(); } },
      ...[['tap', 'Tap'], ['left', 'Swipe left'], ['right', 'Swipe right'], ['up', 'Swipe up'], ['down', 'Swipe down']].map(([value, textContent]) => el('option', { value, textContent })));
    type.value = s.type;
    const text = el('input', { value: s.text, maxLength: 40, ariaLabel: 'Hint text', placeholder: 'Hint text', oninput: (e) => { s.text = e.target.value; refresh(); } });
    const row = el('li', {}, time, type, text, el('button', { type: 'button', textContent: 'Remove', onclick: () => { clip.steps.splice(i, 1); clip.on = 0; syncSteps(); refresh(); } }));
    row.addEventListener('focusin', () => select(i));
    return row;
  }));
  select(clip.on);
}
function select(i) {
  clip.on = i;
  [...$('steps').children].forEach((li, n) => li.classList.toggle('on', n === i));
  const s = clip.steps[i];
  $('marker').hidden = !s;
  if (s) { $('marker').style.left = `${s.x * 100}%`; $('marker').style.top = `${s.y * 100}%`; }
}
video.addEventListener('click', (e) => {
  const r = video.getBoundingClientRect(), s = clip.steps[clip.on];
  if (!s || e.clientY > r.bottom - 40) return; // leave the player's own controls alone
  e.preventDefault();
  s.x = (e.clientX - r.left) / r.width; s.y = (e.clientY - r.top) / r.height;
  s.hand = false; // no longer where the video's own hand points
  select(clip.on); refresh();
});
$('videoFile').onchange = guard(async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  status('Reading the video and looking for good moments…');
  const src = URL.createObjectURL(file);
  await new Promise((ok, no) => { video.onloadedmetadata = ok; video.onerror = () => no(new Error('This browser cannot read that video. Try an MP4 file.')); video.src = src; });
  if (!Number.isFinite(video.duration)) throw new Error('This video has no length information. Convert it to MP4 first.');
  Object.assign(clip, { blob: file, start: 0, end: Math.min(video.duration, 25), steps: [], on: 0 });
  $('videoTools').hidden = false;
  clip.steps = (await suggestSteps(file, clip.start, clip.end, tapCount())).steps;
  creative = await stills(file, clip.start, clip.end);
  await matchColors();
  syncSteps(); render();
});
const tapCount = () => Math.min(10, Math.max(1, Math.round(Number($('tapCount').value)) || 3));
$('addStep').onclick = () => {
  const t = video.currentTime - clip.start;
  if (t < 0 || t >= clip.end - clip.start) return status('Move the video to a point inside the clip first.', true);
  video.pause();
  const step = { t, x: .5, y: .5, type: 'tap', text: 'Tap!' };
  clip.steps.push(step); clip.steps.sort((a, b) => a.t - b.t); clip.on = clip.steps.indexOf(step);
  syncSteps(); refresh();
};
function trim(start, end) {
  if (end - start < 1) return status('The clip must be at least 1 second long.', true);
  clip.steps.forEach((s) => { s.t += clip.start - start; });
  clip.steps = clip.steps.filter((s) => s.t >= 0 && s.t < end - start);
  Object.assign(clip, { start, end, on: 0 });
  syncSteps(); refresh();
}
$('setStart').onclick = () => trim(video.currentTime, clip.end);
$('setEnd').onclick = () => trim(clip.start, video.currentTime);

/* ---------- check and fix ---------- */
function report(rows) { $('report').replaceChildren(...rows.map(([ok, text]) => el('li', { className: ok ? '' : 'bad' }, text))); }

async function shrinkImages() {
  let saved = 0;
  for (const src of findImages(edit.source)) {
    const now = edit.images.get(src) || src;
    if (!/^data:image\/(png|jpeg)/.test(now) || now.length < 40000) continue;
    const img = await image(now).catch(() => null);
    if (!img) continue;
    const c = el('canvas', { width: img.naturalWidth, height: img.naturalHeight }), g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    // Only solid images become JPEG; see-through ones would lose their transparency.
    if (now.startsWith('data:image/png') && g.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v < 255)) continue;
    const small = c.toDataURL('image/jpeg', .7);
    if (small.length < now.length) { saved += now.length - small.length; edit.images.set(src, small); }
  }
  return saved;
}

/** Repairs what needs no AI, then runs the playable for every ticked network. Returns the errors AI could fix. */
async function checkAndFix(rows = []) {
  viewing = null; // checks are about the original
  const from = tab, nets = ticked(), broken = new Set();
  if (from === 'edit') {
    const head = repairHead(edit.source);
    if (head.added.length) { edit.source = head.html; rows.push([true, `Fixed: added missing ${head.added.join(', ')}.`]); }
    const endless = !reportsEnd(edit.source);
    if (endless && ($('trigger').value === 'auto' || ($('trigger').value === 'none' && nets.includes('mintegral')))) {
      $('trigger').value = 'time'; syncEdit();
      rows.push([true, `Fixed: this playable never says when it ends, so the new end card appears after ${$('seconds').value} seconds.`]);
    }
  }
  let url = '';
  try { url = cleanUrl(card.url); } catch {
    if (nets.some((n) => n !== 'mintegral')) rows.push([false, 'Needs you: add the store link in the End card section.']);
  }
  for (const n of nets) {
    status(`Checking ${NETWORKS[n]}…`);
    let out = await makeFile(n, from, url);
    if (out.file.size > LIMIT && from === 'edit') {
      const saved = await shrinkImages();
      if (saved) { rows.push([true, `Fixed: compressed images, saving ${mb(saved * .75)}.`]); out = await makeFile(n, from, url); }
    }
    const bad = [];
    if (out.file.size > LIMIT) bad.push(`it is ${mb(out.file.size)}, over the 5 MB limit`);
    if (out.webm) bad.push('the video is WebM, which may not play on iPhones. Use current Chrome or Safari');
    status(`Playing the ${NETWORKS[n]} version…`);
    testing = true;
    $('phone').scrollIntoView({ block: 'nearest' }); // browsers slow down previews that are off screen
    const run = await testRun($('preview'), n, out.html).finally(() => { testing = false; });
    if (!run.loaded) bad.push('it did not load');
    for (const e of run.errors) { bad.push(`code error: ${e}`); broken.add(`Code error while running: ${e}`); }
    for (const u of run.blocked) { bad.push(`it loads something from outside the file: ${u}`); broken.add(`It tries to load ${u}, but external files are not allowed. Remove the need for it.`); }
    if (run.early) { bad.push('it opens the store without a tap'); broken.add('It opens the store without a tap. The store may only open from a tap on the download button.'); }
    if (bad.length) bad.forEach((b) => rows.push([false, `${NETWORKS[n]}: ${b}.`]));
    else rows.push([true, `${NETWORKS[n]}: runs without errors, ${mb(out.file.size)}.`]);
    report(rows);
  }
  render();
  report(rows);
  return [...broken];
}

/* ---------- variations ---------- */
const skipped = new Set(); // ids of versions the person unticked
const versions = () => variations(tab, card, clip);
const canVary = () => (tab === 'iec' || (tab === 'video' ? !!clip.blob : !!edit.source && $('trigger').value !== 'none'));

function syncVersions() {
  if (viewing) viewing = versions().find((v) => v.id === viewing.id) || null; // follow edits
  if ($('variations').hidden) return;
  const list = canVary() ? versions() : [];
  // Keep keyboard focus when the list is redrawn.
  const focus = document.activeElement?.dataset?.version;
  $('versions').replaceChildren(...(list.length ? list.map((v) => {
    const on = (viewing?.id || 'original') === v.id;
    const box = el('input', { type: 'checkbox', checked: !skipped.has(v.id), onchange: (e) => { if (e.target.checked) skipped.delete(v.id); else skipped.add(v.id); syncVersions(); } });
    const look = el('button', { type: 'button', textContent: on ? 'Viewing' : 'View', ariaPressed: String(on), ariaLabel: `View ${v.label}`, onclick: () => { viewing = v.id === 'original' ? null : v; render(); $('phone').scrollIntoView({ block: 'nearest' }); } });
    box.dataset.version = `box-${v.id}`; look.dataset.version = `view-${v.id}`;
    return el('li', {}, el('label', {}, box, v.label), look);
  }) : [el('li', {}, tab === 'edit' && edit.source ? 'Choose a new end card first; variations change the end card.' : 'Choose a file first.')]));
  if (focus) $('versions').querySelector(`[data-version="${focus}"]`)?.focus({ preventScroll: true });
  const count = list.filter((v) => !skipped.has(v.id)).length * ticked().length;
  $('exportAll').disabled = busy || !count;
  $('exportAll').textContent = count ? `Export ${count} file${count > 1 ? 's' : ''}` : 'Export variations';
}

$('vary').onclick = () => {
  const open = $('variations').hidden;
  $('variations').hidden = !open;
  $('vary').setAttribute('aria-expanded', open);
  if (!open && viewing) { viewing = null; render(); } else syncVersions();
};

$('exportAll').onclick = () => working(async () => {
  const from = tab, nets = ticked(), url = storeLink(nets, from), files = [], big = [];
  let webm = false;
  // Versions with their own start need a new compression, so they go last and the shared clip is made once.
  const chosen = versions().filter((v) => !skipped.has(v.id)).sort((a, b) => !!a.clip?.start - !!b.clip?.start);
  for (const v of chosen) {
    for (const n of nets) {
      status(`Making ${NETWORKS[n]}: ${v.label}…`);
      const out = await makeFile(n, from, url, v);
      if (out.file.size > LIMIT) big.push(`${NETWORKS[n]}: ${v.label}`);
      webm ||= out.webm;
      files.push([`${n}/${out.name}.${n === 'mintegral' ? 'zip' : 'html'}`, new Uint8Array(await out.file.arrayBuffer())]);
    }
  }
  const name = `${safeName(card.name)}_${from}_variations.zip`;
  save(await zip(files), name);
  status(`Exported ${files.length} files in ${name}. Unzip it, then upload the files inside one by one.${big.length ? ` Over the 5 MB limit: ${big.join(', ')}.` : ''}${webm ? ' The videos are WebM, which may not play on iPhones. Use current Chrome or Safari.' : ''}`, !!big.length || webm);
});

/* ---------- AI ---------- */
let stopper = null;
async function working(fn) {
  if (busy) return;
  busy = true;
  stopper = new AbortController();
  const buttons = ['export', 'exportAll', 'check', 'generate', 'setTaps', 'change', 'undo'].map($);
  buttons.forEach((b) => { b.disabled = true; });
  clearTimeout(timer);
  try { await fn(); }
  catch (e) { status(e.name === 'AbortError' ? 'Stopped.' : e.message, e.name !== 'AbortError'); }
  finally { busy = false; $('stop').hidden = true; buttons.forEach((b) => { b.disabled = false; }); $('export').disabled = !previewHtml() || !ticked().length; syncVersions(); }
}
$('stop').onclick = () => stopper?.abort();

async function ai(path, body, label) {
  $('stop').hidden = false;
  const began = Date.now();
  let chars = 0;
  const show = () => status(`${label} ${Math.round((Date.now() - began) / 1000)}s${chars ? `, ${chars.toLocaleString()} characters written` : ''}`);
  const clock = setInterval(show, 1000);
  show();
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: stopper.signal });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    for (;;) {
      const { value, done } = await reader.read();
      const lines = (rest + (value || '')).split('\n');
      rest = lines.pop();
      for (const l of lines) {
        const m = JSON.parse(l);
        if (m.error) throw new Error(m.error);
        if (m.done) return m.done;
        chars = m.chars;
      }
      if (done) throw new Error('The connection to the tool was lost. Try again.');
    }
  } finally { clearInterval(clock); $('stop').hidden = true; }
}

async function change(request, label) {
  let now = edit.source;
  for (const [old, fresh] of edit.images) now = now.split(old).join(fresh);
  const { html, untuck } = tuck(now);
  const r = await ai('/api/repair', { html, request }, label);
  if (r.edits.length) {
    const next = untuck(applyEdits(html, r.edits));
    edit.undo.push(edit.source);
    setPlayable(next, true);
  }
  return r;
}


$('setTaps').onclick = () => working(async () => {
  const count = $('tapCount').value = tapCount();
  const { blob, start, end } = clip;
  const { steps, hand } = await suggestSteps(blob, start, end, count, (p) => status(`Watching the clip… ${Math.round(p * 100)}%`));
  if (!steps.length) throw new Error('No clear moments for taps were found. Add them by hand, or choose another part of the video.');
  if (clip.blob !== blob || clip.start !== start || clip.end !== end) throw new Error('The clip changed while taps were being chosen. Try again.');
  Object.assign(clip, { steps, on: 0 });
  syncSteps(); render();
  $('steps').querySelector('button').click(); // show the first one on the video
  status(`Set ${steps.length} of ${count} taps. ${hand ? 'They follow the hand in your video.' : 'No hand was found in the video, so these are guesses from movement. Check each one.'}`, !hand);
});

$('generate').onclick = () => working(async () => {
  report([]);
  status('Picking frames from the clip…');
  const shots = await frames(clip.blob, clip.start, clip.end, 8);
  const made = await ai('/api/generate', { frames: shots.map(({ canvas, ...f }) => f), name: card.name, notes: $('wishes').value, icon: !!card.icon }, 'Claude is building your game.');
  const cut = (_, f, x, y, w, h) => {
    const c = shots[f - 1]?.canvas;
    if (!c || !(w > 0 && h > 0)) return 'data:,';
    const out = el('canvas', { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
    out.getContext('2d').drawImage(c, -x, -y);
    return out.toDataURL('image/jpeg', .85);
  };
  const html = made.html
    .replace(/\{\{CROP:\s*(\d+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\}\}/g, cut)
    .replace(/\{\{ICON\}\}/g, () => card.icon || 'data:,');
  edit.undo = [];
  setPlayable(html);
  show('edit');
  const rows = [];
  let broken = await checkAndFix(rows);
  for (let tries = 0; broken.length && tries < 2; tries++) {
    const r = await change(broken.join('\n'), 'Claude is fixing the problems found.');
    rows.length = 0;
    rows.push([true, `AI repair: ${r.summary}`]);
    if (!r.edits.length) break;
    broken = await checkAndFix(rows);
  }
  status(`Your mini-game is ready to try in the preview.${broken.length ? ' Some problems remain, listed below.' : ''}`, !!broken.length);
});

$('change').onclick = () => working(async () => {
  const request = $('request').value.trim();
  if (!request) throw new Error('Write what should change first.');
  const r = await change(request, 'Claude is changing the playable.');
  const broken = await checkAndFix([[!!r.edits.length, r.summary]]);
  if (r.edits.length) $('request').value = '';
  status(`${r.edits.length ? 'Changed' : 'Nothing was changed'}.`, !!broken.length);
});
$('undo').onclick = () => { setPlayable(edit.undo.pop(), true); report([]); };

$('check').onclick = () => working(async () => {
  if (!previewHtml()) throw new Error('Choose a file first.');
  if (!ticked().length) throw new Error('Tick at least one ad network.');
  const rows = [];
  let broken = await checkAndFix(rows);
  if (broken.length && tab === 'edit') {
    if (!aiReady) rows.push([false, 'These code problems need AI repair, which only works in the copy on your computer, signed in to a Claude plan.']);
    else {
      const r = await change(broken.join('\n'), 'Claude is fixing the problems found.');
      rows.length = 0;
      rows.push([!!r.edits.length, `AI repair: ${r.summary}`]);
      if (r.edits.length) broken = await checkAndFix(rows);
    }
    report(rows);
  }
  const left = rows.filter(([ok]) => !ok).length;
  status(left ? `${left} problem${left > 1 ? 's' : ''} left, listed below.` : 'All checks passed.', !!left);
});

let aiReady = false;
// Only the copy run on a computer has a server for AI; on static hosting the AI sections stay hidden.
fetch('api/ai').then((r) => r.json()).then(({ ready, plan }) => {
  document.querySelectorAll('.ai').forEach((s) => { s.hidden = false; });
  aiReady = ready;
  const text = ready
    ? 'AI runs on your Claude plan and counts toward its usage limits.'
    : plan === 'missing' ? 'Optional: this needs a Claude plan. Install Claude Code and sign in with your Claude plan, then refresh this page.'
      : 'Optional: this needs a Claude plan. To connect it, run “claude auth login” in a terminal, then refresh this page.';
  document.querySelectorAll('.aiState').forEach((p) => { p.textContent = text; });
}).catch(() => {});

syncCard();
show('video');
