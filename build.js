import { openStore, whenShown, mountEndCard, mountVideo, hookPlayable } from './runtime.js';

export const LIMIT = 5e6; // all three networks: 5 MB, counted the strict way
export const NETWORKS = { applovin: 'AppLovin', unity: 'Unity Ads', mintegral: 'Mintegral' };
// Unity adds MRAID itself and Mintegral has none; only AppLovin gets the tag.
const MRAID_TAG = { applovin: '<script src="mraid.js"></script>' };

// "<" is escaped so user text can never close the script tag.
export const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export function cleanUrl(input) {
  let u;
  try { u = new URL(input.trim()); } catch { throw new Error('Enter a full store link, starting with https://'); }
  if (!['https:', 'http:', 'market:', 'itms-apps:'].includes(u.protocol)) throw new Error('The store link must start with https://');
  return u.href.replace(/'/g, '%27');
}

const compact = (code) => String(code).replace(/\n\s+/g, '\n');

const page = (net, title, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<title>${title.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</title>
${MRAID_TAG[net] || ''}
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}</style></head><body>
<script>(function(){${compact(openStore)}
${compact(whenShown)}
${compact(mountEndCard)}
${body}})()</script></body></html>`;

const NOTIFY = "function gameOver(){if(window.gameEnd)window.gameEnd()}";
// Unity does not allow the first tap to open the store, so its button waits for an interaction.
const showCard = (net, card, lock, onDone = 'null') => `${NOTIFY}
var shown=false;function go(){openStore(${js(net)},${js(card.url)})}
function showCard(){if(shown)return;shown=true;var h=document.createElement('div');document.body.appendChild(h);mountEndCard(h,${js({ ...card, lock: net === 'unity' && lock })},go,${onDone})}`;

export const buildIec = (net, card) => page(net, card.name, `${showCard(net, card, true, net === 'mintegral' ? 'gameOver' : 'null')}
showCard();whenShown(${js(net)},function(){},function(){})`);

export function buildVideo(net, video, card) {
  // Mintegral needs a visible download button all the time. Unity wants sound to follow the iOS mute switch, which video sound does not.
  const cfg = { ...video, sound: net !== 'unity', cta: net === 'mintegral' ? { text: card.cta, bg: card.accent, fg: card.ctaFg } : null };
  return page(net, card.name, `${compact(mountVideo)}
${showCard(net, card, !video.steps.length)}
var h=document.createElement('div');document.body.appendChild(h);
var v=mountVideo(h,${js(cfg)},function(){showCard();${net === 'mintegral' ? 'gameOver()' : ''}},go);
whenShown(${js(net)},v.start,v.setVisible)`);
}

const STORE_URL = /(?:https?:(?:\\?\/){2}(?:apps\.apple\.com|itunes\.apple\.com|play\.google\.com\\?\/store)|itms-apps:(?:\\?\/){2}|market:(?:\\?\/){2})(?:\\\/|[^\s"'`<>\\)])*/g;
const DATA_IMAGE = /data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+/g;

export const findUrls = (html) => [...new Set((html.match(STORE_URL) || []).map((u) => u.replace(/\\\//g, '/')))];
export const findImages = (html) => [...new Set(html.match(DATA_IMAGE) || [])];

export const reportsEnd = (html) => /gameEnd|ENDCARD_SHOWN|COMPLETED/.test(html);

/** opts: { url, images: Map(old→new), card, trigger: 'none'|'auto'|'time', seconds } */
export function buildEdited(net, source, { url, images = new Map(), card, trigger = 'none', seconds = 0 }) {
  let html = source.replace(DATA_IMAGE, (d) => images.get(d) || d).replace(/<script[^>]*\bsrc=["'][^"']*mraid\.js["'][^>]*>\s*<\/script>/gi, '');
  if (url) html = html.replace(STORE_URL, () => url);
  const useCard = card && trigger !== 'none';
  const from = { mraid: /\bmraid\b/.test(html), gameReady: /\bgameReady\b/.test(html) };
  const mintOnly = net !== 'mintegral' && from.gameReady && !from.mraid;
  const head = `${MRAID_TAG[net] || ''}<script>(function(){${compact(openStore)}
${compact(whenShown)}
${useCard ? `${compact(mountEndCard)}
${showCard(net, card, true)}
function finish(){if(shown)return;showCard();${net === 'mintegral' ? 'gameOver()' : ''}}` : ''}
(${compact(hookPlayable)})(${js(net)},${js(url || '')},${js(from)},${useCard && trigger === 'auto' ? 'finish' : 'null'});
${mintOnly ? `window.gameReady=function(){whenShown(${js(net)},function(){if(window.gameStart)window.gameStart()},function(v){if(!v&&window.gameClose)window.gameClose()})};` : ''}
${useCard && trigger === 'time' ? timed(net, seconds) : ''}})()</script>`;
  const at = html.match(/<head[^>]*>/i) || html.match(/<html[^>]*>/i) || html.match(/<!doctype[^>]*>/i);
  const i = at ? at.index + at[0].length : 0;
  return html.slice(0, i) + head + html.slice(i);
}

function timed(net, seconds) {
  const wait = `setTimeout(finish,${Number(seconds) * 1000})`;
  if (net !== 'mintegral') return `window.addEventListener('load',function(){whenShown(${js(net)},function(){${wait}},function(){})});`;
  // The playable may define gameStart itself, so wrap it once everything has loaded, before gameReady is answered.
  return `document.addEventListener('DOMContentLoaded',function(){var s=window.gameStart,on=false;window.gameStart=function(){if(s)s();if(!on){on=true;${wait}}};if(!window.gameReady)window.addEventListener('load',function(){if(!on){on=true;${wait}}})});`;
}

/** Adds the basics every network expects. Returns the page and what was added. */
export function repairHead(html) {
  const added = [];
  if (!/<head[^>]*>/i.test(html)) {
    const at = html.match(/<html[^>]*>/i) || html.match(/<!doctype[^>]*>/i);
    const i = at ? at.index + at[0].length : 0;
    html = `${html.slice(0, i)}<head></head>${html.slice(i)}`;
  }
  const put = (tag) => { html = html.replace(/<head[^>]*>/i, (h) => h + tag); };
  if (!/<meta[^>]+name=["']?viewport/i.test(html)) { put('<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">'); added.push('screen size setting'); }
  if (!/<meta[^>]+charset/i.test(html)) { put('<meta charset="utf-8">'); added.push('text encoding'); }
  if (!/^\s*<!doctype html/i.test(html)) { html = `<!DOCTYPE html>\n${html.replace(/<!doctype[^>]*>/i, '')}`; added.push('HTML type'); }
  return { html, added };
}

/** Swaps embedded files for short tokens so only code is sent for repair. */
export function tuck(html) {
  const files = [];
  return {
    html: html.replace(/data:[\w.+/-]+;base64,[A-Za-z0-9+/=]{100,}/g, (d) => { let i = files.indexOf(d); if (i < 0) i = files.push(d) - 1; return `data:ASSET_${i}`; }),
    untuck: (s) => s.replace(/data:ASSET_(\d+)/g, (t, i) => files[i] ?? t),
  };
}

/** All edits apply or none do. */
export function applyEdits(html, edits) {
  for (const { find, replace } of edits) {
    if (!find || html.split(find).length !== 2) throw new Error('The AI repair did not match this playable, so nothing was changed. Try again.');
    html = html.replace(find, () => replace);
  }
  return html;
}

export const safeName = (name) => name.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'playable';

function crc32(bytes) {
  let c = -1;
  for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return ~c >>> 0;
}

/** files: [path, bytes] pairs */
export async function zip(files) {
  const body = [], index = [];
  let offset = 0, indexSize = 0;
  for (const [name, raw] of files) {
    const path = new TextEncoder().encode(name);
    const data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const shared = new DataView(new ArrayBuffer(26)); // the fields both headers have in common
    [[0, 20], [2, 0], [4, 8], [6, 0], [8, 33]].forEach(([at, v]) => shared.setUint16(at, v, true));
    shared.setUint32(10, crc32(raw), true); shared.setUint32(14, data.length, true); shared.setUint32(18, raw.length, true);
    shared.setUint16(22, path.length, true);
    const local = new DataView(new ArrayBuffer(4)); local.setUint32(0, 0x04034b50, true);
    const central = new DataView(new ArrayBuffer(6)); central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true);
    const tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, offset, true);
    body.push(local, shared, path, data);
    index.push(central, shared, tail, path);
    offset += 30 + path.length + data.length;
    indexSize += 46 + path.length;
  }
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, indexSize, true); end.setUint32(16, offset, true);
  return new Blob([...body, ...index, end], { type: 'application/zip' });
}

/** Laid out the way Mintegral asks: name.zip > name/name.html */
export const zipHtml = (name, html) => zip([[`${name}/${name}.html`, new TextEncoder().encode(html)]]);

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', json: 'application/json', wasm: 'application/wasm' };

export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

export async function unzip(buffer) {
  const v = new DataView(buffer), files = new Map();
  let e = buffer.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This ZIP file could not be read.');
  let p = v.getUint32(e + 16, true), total = 0;
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), local = v.getUint32(p + 42, true);
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, p + 46, nameLen));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (name.endsWith('/') || name.startsWith('__MACOSX')) continue;
    if ((total += full) > 200e6) throw new Error('This ZIP is too large when unpacked.');
    if (method !== 0 && method !== 8) throw new Error('This ZIP uses a compression type that is not supported.');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = new Blob([new Uint8Array(buffer, start, size)]);
    const out = method === 0 ? raw : new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw')));
    files.set(name, new Uint8Array(await out.arrayBuffer()));
  }
  return files;
}

/** Turns an unzipped playable into one HTML file. Paths assembled at runtime by code cannot be found. */
export function inlineFiles(files) {
  const pages = [...files.keys()].filter((n) => /\.html?$/i.test(n)).sort((a, b) => a.split('/').length - b.split('/').length || (/index/i.test(b) - /index/i.test(a)));
  if (!pages.length) throw new Error('There is no HTML file in this ZIP.');
  const base = pages[0].slice(0, pages[0].lastIndexOf('/') + 1);
  const text = (n) => new TextDecoder().decode(files.get(n));
  const find = (ref) => { const n = base + ref.replace(/^\.?\//, '').split(/[?#]/)[0]; return files.has(n) ? n : null; };
  let deferred = '';
  let html = text(pages[0]).replace(/<script\b([^>]*?)\ssrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (all, a, src, b) => {
    const n = find(src);
    if (!n) return all;
    const attrs = `${a}${b}`;
    const tag = `<script${attrs.replace(/\s(defer|async|crossorigin)(=("[^"]*"|'[^']*'))?/gi, '')}>${text(n).replace(/<\/script/gi, '<\\/script')}</script>`;
    if (!/\sdefer\b/i.test(attrs)) return tag;
    deferred += tag;
    return '';
  }).replace(/<link\b[^>]*>/gi, (all) => {
    const n = /stylesheet/i.test(all) && find(all.match(/href=["']([^"']+)/i)?.[1] || '');
    return n ? `<style>${text(n)}</style>` : all;
  });
  if (deferred) { const i = html.lastIndexOf('</body>'); html = i < 0 ? html + deferred : html.slice(0, i) + deferred + html.slice(i); }
  for (const [name, bytes] of files) {
    const mime = MIME[name.split('.').pop().toLowerCase()];
    if (!mime) continue;
    const rel = name.slice(name.startsWith(base) ? base.length : 0).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const data = `data:${mime};base64,${base64(bytes)}`;
    html = html.replace(new RegExp(`(["'(])(?:\\.{0,2}/)*${rel}(?=["')])`, 'g'), (_, q) => q + data);
  }
  return html;
}
