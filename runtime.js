// These functions are copied into exported playables with toString().
// Each must be self-contained: no imports and no outer variables.

export function openStore(net, url) {
  if (net === 'mintegral') { if (window.install) window.install(); }
  else if (window.mraid && window.mraid.open) window.mraid.open(url);
  else window.open(url, '_blank');
}

// Networks preload ads off screen. start() runs once when the ad is really shown;
// setVisible() follows later hiding and showing.
export function whenShown(net, start, setVisible) {
  let done = false;
  const once = () => { if (!done) { done = true; start(); } };
  if (net === 'mintegral') {
    window.gameStart = once;
    window.gameClose = () => setVisible(false);
    // Without Mintegral's gameReady the file was opened locally, so just start.
    const ready = () => { if (window.gameReady) window.gameReady(); else once(); };
    if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready);
    return;
  }
  const m = window.mraid;
  if (!m || !m.getState) return once();
  const check = () => {
    m.addEventListener('viewableChange', (v) => { if (v) once(); setVisible(!!v); });
    if (!m.isViewable || m.isViewable()) once();
  };
  if (m.getState() === 'loading') m.addEventListener('ready', check);
  else check();
}

export function mountEndCard(host, cfg, open, onDone) {
  const root = host.attachShadow({ mode: 'open' });
  const el = (tag, cls, props) => Object.assign(document.createElement(tag), { className: cls || '' }, props);
  const style = el('style');
  style.textContent = `
    :host{all:initial;position:fixed;inset:0;z-index:2147483647;font-family:-apple-system,system-ui,Roboto,sans-serif}
    *{box-sizing:border-box;margin:0;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
    .c{position:absolute;inset:0;background:${cfg.bg};color:${cfg.fg};display:flex;flex-direction:column;align-items:center;gap:2vh;padding:max(8vh,44px) 20px max(6vh,32px);text-align:center;overflow:hidden}
    .head{display:flex;align-items:center;gap:12px;max-width:100%;text-align:left}
    .icon{width:60px;height:60px;border-radius:14px;object-fit:cover;flex:none}
    h1{font-size:21px;line-height:1.15}.rate{font-size:14px;margin-top:3px}.star{color:#ffc93c}
    .stage{position:relative;flex:1;min-height:0;width:100%;touch-action:none;display:grid;place-items:center}
    .stage>*{grid-area:1/1}
    .shot{max-width:100%;max-height:100%;border-radius:16px;object-fit:contain;transition:transform .3s,opacity .3s}
    .stage .shot{position:absolute;inset:0;margin:auto}
    .off{opacity:0;pointer-events:none}
    .tag{font-size:17px;line-height:1.3;max-width:34ch}
    button{font:inherit;color:inherit;border:0;background:none;cursor:pointer}
    button:focus-visible{outline:3px solid ${cfg.fg};outline-offset:3px}
    .cta{background:${cfg.accent};color:${cfg.ctaFg};font-size:21px;font-weight:800;padding:15px 34px;min-width:min(280px,80%);border-radius:999px;flex:none}
    .lock.wait .cta{visibility:hidden}
    .done .cta{animation:p 1s infinite alternate ease-in-out}
    .box{z-index:2;display:grid;justify-items:center;gap:16px;font-size:18px;font-weight:700}
    .box img,.ph{width:min(44vw,24vh);height:min(44vw,24vh);border-radius:22%;object-fit:cover;background:${cfg.accent}}
    .wait .box{animation:p .8s infinite alternate ease-in-out}
    .hit{animation:s .25s!important}
    canvas{z-index:2;border-radius:16px;position:absolute;inset:0;margin:auto;transition:opacity .4s}
    .hint{z-index:3;position:absolute;bottom:14px;background:#000b;color:#fff;padding:8px 16px;border-radius:99px;font-size:15px;font-weight:700;pointer-events:none}
    .dots{position:absolute;bottom:8px;display:flex;gap:6px;z-index:3}.dots i{width:8px;height:8px;border-radius:9px;background:#fff;opacity:.5;box-shadow:0 0 3px #000}.dots .on{opacity:1}
    @keyframes p{to{transform:scale(1.06)}}
    @keyframes s{25%{transform:rotate(-7deg) scale(1.1)}75%{transform:rotate(7deg) scale(1.1)}}
    @media(orientation:landscape){.c{gap:8px;padding:14px 24px}.tag{display:none}.cta{padding:10px 30px}.icon{width:44px;height:44px}}
    @media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;
  const card = el('div', cfg.lock ? 'c wait lock' : 'c wait');
  const head = el('div', 'head');
  if (cfg.icon) head.append(el('img', 'icon', { src: cfg.icon, alt: '' }));
  const title = el('div');
  title.append(el('h1', '', { textContent: cfg.name }));
  if (cfg.rating > 0) {
    const rate = el('div', 'rate');
    rate.append(el('span', 'star', { textContent: '★ ' }), Number(cfg.rating).toFixed(1));
    title.append(rate);
  }
  head.append(title);
  const stage = el('div', 'stage');
  const shots = cfg.shots.map((src, i) => el('img', 'shot' + (i ? ' off' : ''), { src, alt: 'Screenshot ' + (i + 1), draggable: false }));
  stage.append(...shots);
  const cta = el('button', 'cta', { textContent: cfg.cta, onclick: () => open(cfg.url) });
  card.append(head, stage);
  if (cfg.tagline) card.append(el('p', 'tag', { textContent: cfg.tagline }));
  card.append(cta);
  root.append(style, card);
  const finish = () => {
    if (card.classList.contains('done')) return;
    card.classList.remove('wait'); card.classList.add('done');
    if (onDone) onDone();
  };
  // Scratch and gallery need screenshots; without them fall back to tapping.
  const kind = shots.length < (cfg.style === 'gallery' ? 2 : 1) ? 'tap' : cfg.style;

  let index = 0;
  const gallery = () => {
    if (shots.length < 2) return;
    const dots = el('div', 'dots');
    dots.append(...shots.map((_, i) => el('i', i ? '' : 'on')));
    stage.append(dots);
    const go = (step) => {
      index = (index + step + shots.length) % shots.length;
      shots.forEach((s, i) => { s.classList.toggle('off', i !== index); s.style.transform = ''; dots.children[i].className = i === index ? 'on' : ''; });
      finish();
    };
    let from = null;
    stage.onpointerdown = (e) => { from = e.clientX; stage.setPointerCapture(e.pointerId); };
    stage.onpointermove = (e) => { if (from !== null) shots[index].style.transform = `translateX(${e.clientX - from}px)`; };
    stage.onpointercancel = () => { from = null; shots[index].style.transform = ''; };
    stage.onpointerup = (e) => { if (from === null) return; const d = e.clientX - from; from = null; go(d > 30 ? -1 : 1); };
  };

  if (kind === 'tap') {
    const box = el('button', 'box');
    const label = el('span');
    let left = 3;
    const say = () => { label.textContent = `${cfg.hint || 'Tap to open!'} (${left})`; };
    box.append(cfg.icon ? el('img', '', { src: cfg.icon, alt: '', draggable: false }) : el('div', 'ph'), label);
    say();
    shots.forEach((s) => s.classList.add('off'));
    box.onclick = () => {
      box.classList.remove('hit'); void box.offsetWidth; box.classList.add('hit');
      left--; say();
      if (left) return;
      box.onclick = null;
      setTimeout(() => {
        if (shots.length) { box.remove(); shots[0].classList.remove('off'); gallery(); } else label.textContent = '';
        finish();
      }, 250);
    };
    stage.append(box);
  } else if (kind === 'scratch') {
    const hint = el('div', 'hint', { textContent: cfg.hint || 'Scratch to reveal!' });
    const cv = el('canvas');
    stage.append(cv, hint);
    let ctx, rubbed = 0, last = null, begun = false;
    const cover = () => {
      if (begun || !shots[0].naturalWidth) return;
      const k = Math.min(1, stage.clientWidth / shots[0].naturalWidth, stage.clientHeight / shots[0].naturalHeight);
      cv.width = shots[0].naturalWidth * k; cv.height = shots[0].naturalHeight * k;
      ctx = cv.getContext('2d');
      ctx.fillStyle = cfg.accent; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = 'rgba(255,255,255,.18)';
      for (let x = -cv.height; x < cv.width; x += 36) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 14, 0); ctx.lineTo(x + 14 + cv.height, cv.height); ctx.lineTo(x + cv.height, cv.height); ctx.fill(); }
    };
    shots[0].decode().then(cover, cover);
    window.addEventListener('resize', cover);
    const rub = (e) => {
      if (!last || !ctx) return;
      const r = cv.getBoundingClientRect();
      const p = [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height];
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = Math.max(44, cv.width / 5); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke();
      rubbed += Math.hypot(p[0] - last[0], p[1] - last[1]);
      last = p; begun = true; hint.remove();
      if (rubbed * ctx.lineWidth >= cv.width * cv.height * .4) { cv.style.opacity = 0; cv.style.pointerEvents = 'none'; last = null; gallery(); finish(); }
    };
    cv.onpointerdown = (e) => { const r = cv.getBoundingClientRect(); cv.setPointerCapture(e.pointerId); last = [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; rub(e); };
    cv.onpointermove = rub;
    cv.onpointerup = cv.onpointercancel = () => { last = null; };
  } else {
    gallery();
    stage.append(el('div', 'hint', { textContent: cfg.hint || 'Swipe to explore', style: 'bottom:28px' }));
    stage.addEventListener('pointerdown', () => root.querySelector('.hint')?.remove());
  }
}

export function mountVideo(host, cfg, onEnd, open) {
  host.innerHTML = `<style>
    #pv{position:fixed;inset:0;background:#000;overflow:hidden;touch-action:none;font-family:-apple-system,system-ui,Roboto,sans-serif}
    #pv video{position:absolute;width:100%;height:100%;object-fit:contain}
    #pv video::-webkit-media-controls{display:none!important}
    #pv .get{position:absolute;z-index:2;left:50%;bottom:max(2vh,10px);transform:translateX(-50%);border:0;border-radius:99px;padding:10px 26px;font:800 17px system-ui,sans-serif;cursor:pointer}
    #pv button:not(.get){position:absolute;width:96px;height:96px;margin:-48px;border:0;background:none;padding:0;touch-action:none}
    #pv button:not(.get)::before{content:"";position:absolute;inset:12px;border-radius:50%;border:5px solid #fff;box-shadow:0 0 0 3px #0006,inset 0 0 0 3px #0006;animation:pvr .8s infinite alternate}
    #pv svg{position:absolute;left:44px;top:44px;width:58px;filter:drop-shadow(0 3px 4px #0009)}
    #pv p{position:absolute;left:0;right:0;margin:0 auto;width:fit-content;max-width:86%;padding:10px 18px;border-radius:14px;background:#000c;color:#fff;font-size:20px;font-weight:800;text-align:center;pointer-events:none}
    #pv .left svg{animation:pvl 1s infinite}#pv .right svg{animation:pvri 1s infinite}#pv .up svg{animation:pvu 1s infinite}#pv .down svg{animation:pvd 1s infinite}
    @keyframes pvr{to{transform:scale(1.2)}}@keyframes pvl{to{transform:translateX(-80px)}}@keyframes pvri{to{transform:translateX(80px)}}@keyframes pvu{to{transform:translateY(-80px)}}@keyframes pvd{to{transform:translateY(80px)}}
  </style><div id="pv"><video playsinline webkit-playsinline muted preload="auto"></video></div>`;
  const box = host.querySelector('#pv');
  const video = box.querySelector('video');
  const steps = cfg.steps.slice().sort((a, b) => a.t - b.t);
  let next = 0, waiting = false, ended = false, started = false, loaded = false;
  video.muted = true;
  const play = () => { const p = video.play(); if (p) p.catch(() => {}); };
  const end = () => { if (ended) return; ended = true; video.pause(); host.remove(); onEnd(); };
  if (cfg.cta) {
    const get = document.createElement('button');
    get.className = 'get'; get.textContent = cfg.cta.text;
    get.style.background = cfg.cta.bg; get.style.color = cfg.cta.fg;
    get.onclick = open;
    box.append(get);
  }
  const ask = (s) => {
    waiting = true; video.pause();
    const b = document.createElement('button');
    b.className = s.type; b.setAttribute('aria-label', s.text || s.type);
    if (!s.hand || s.type !== 'tap') b.innerHTML = '<svg viewBox="0 0 40 48"><path fill="#fff" stroke="#222" stroke-width="2" stroke-linejoin="round" d="M12 26V6a4 4 0 0 1 8 0v13l12 3c4 1 5 4 4 8l-3 11c-1 4-3 5-7 5h-6c-3 0-5-1-7-4L4 31c-3-4 3-9 8-5z"/></svg>';
    const place = () => {
      const k = Math.min(box.clientWidth / video.videoWidth, box.clientHeight / video.videoHeight);
      const w = video.videoWidth * k, h = video.videoHeight * k;
      b.style.left = (box.clientWidth - w) / 2 + w * s.x + 'px';
      b.style.top = (box.clientHeight - h) / 2 + h * s.y + 'px';
    };
    place(); window.addEventListener('resize', place);
    const text = document.createElement('p');
    text.textContent = s.text; text.style[s.y > .5 ? 'top' : 'bottom'] = '12%';
    const go = () => {
      window.removeEventListener('resize', place);
      b.remove(); text.remove(); waiting = false; next++; video.muted = !cfg.sound; play();
    };
    if (s.type === 'tap') b.onclick = go;
    else {
      let from = null;
      b.onpointerdown = (e) => { from = [e.clientX, e.clientY]; b.setPointerCapture(e.pointerId); };
      b.onpointerup = (e) => {
        if (!from) return;
        const dx = e.clientX - from[0], dy = e.clientY - from[1]; from = null;
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        if (Math.hypot(dx, dy) > 25 && dir === s.type) go();
      };
      b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') go(); };
    }
    box.append(b); if (s.text) box.append(text);
  };
  const tick = () => {
    if (ended) return;
    if (!waiting) {
      if (next < steps.length && video.currentTime >= cfg.start + steps[next].t) ask(steps[next]);
      else if (video.ended || video.currentTime >= cfg.end) return end();
    }
    requestAnimationFrame(tick);
  };
  const begin = () => { if (started && loaded) { play(); tick(); } };
  const load = (blob) => {
    video.src = URL.createObjectURL(blob);
    video.onerror = end;
    video.onloadeddata = () => { if (cfg.start) video.currentTime = cfg.start; loaded = true; begin(); };
  };
  // If autoplay is refused, the first touch starts the video.
  box.addEventListener('pointerdown', () => { if (started && !waiting && video.paused) play(); });
  if (cfg.video) {
    const [meta, data] = cfg.video.split(',');
    load(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: meta.slice(5).split(';')[0] }));
  } else window.addEventListener('message', (e) => { if (e.data instanceof Blob) load(e.data); });
  return {
    start() { started = true; begin(); },
    setVisible(v) { if (!v) video.pause(); else if (started && loaded && !waiting && !ended) play(); },
  };
}

// Runs before an uploaded playable. Whatever network it was made for, its store clicks
// go through the chosen network, and the end of the game is spotted.
export function hookPlayable(net, url, from, onGameEnd) {
  const mint = net === 'mintegral';
  const orDefine = (name, value) => { if (!window[name]) window[name] = value; };
  if (url || mint) {
    const open = window.open.bind(window);
    const go = () => {
      if (mint) { if (window.install) window.install(); }
      else if (window.mraid && window.mraid.open) window.mraid.open(url);
      else open(url, '_blank');
    };
    window.open = () => { go(); return null; };
    orDefine('FbPlayableAd', { onCTAClick: go });
    orDefine('ExitApi', { exit: go });
    if (!mint) {
      orDefine('install', go);
      let tries = 0;
      const timer = setInterval(() => {
        const m = window.mraid;
        if (m && m.open) { const o = m.open.bind(m); try { m.open = () => o(url); } catch {} clearInterval(timer); }
        if (++tries > 200) clearInterval(timer);
      }, 50);
    } else if (from.mraid) {
      // Mintegral has no MRAID, so answer the calls an MRAID playable makes.
      const size = () => ({ width: innerWidth, height: innerHeight });
      window.mraid = {
        open: go, getState: () => 'default', isViewable: () => true, getVersion: () => '2.0', getPlacementType: () => 'interstitial',
        getMaxSize: size, getScreenSize: size, getCurrentPosition: () => ({ x: 0, y: 0, ...size() }), getDefaultPosition: () => ({ x: 0, y: 0, ...size() }),
        supports: () => false, removeEventListener() {}, useCustomClose() {}, close() {}, expand() {}, setOrientationProperties() {}, setExpandProperties() {},
        addEventListener(name, f) { if (name === 'ready') setTimeout(f); if (name === 'viewableChange') setTimeout(() => f(true)); },
      };
    }
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (a && /^(https?|market|itms-apps):/.test(a.href)) { e.preventDefault(); go(); }
    }, true);
  }
  if (mint) {
    orDefine('gameStart', () => {});
    orDefine('gameClose', () => document.querySelectorAll('audio,video').forEach((n) => n.pause()));
    if (!from.gameReady) window.addEventListener('load', () => { if (window.gameReady) window.gameReady(); });
  }
  if (!onGameEnd) return;
  // The network may define these before or after this script runs.
  let gameEnd = window.gameEnd, analytics = window.ALPlayableAnalytics, told = false;
  const end = () => { if (gameEnd && !told) { told = true; gameEnd(); } onGameEnd(); };
  const track = { trackEvent: (name) => { if (analytics) analytics.trackEvent(name); if (name === 'ENDCARD_SHOWN' || name === 'COMPLETED') onGameEnd(); } };
  const define = (name, get, set) => { try { Object.defineProperty(window, name, { configurable: true, get, set }); } catch { window[name] = get(); } };
  define('gameEnd', () => end, (f) => { gameEnd = f; });
  define('ALPlayableAnalytics', () => track, (a) => { analytics = a; });
}
