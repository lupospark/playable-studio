// Runs inside the sandboxed page being tested, before its own code. Must be self-contained.
function harness(mint) {
  const tell = (kind, text) => parent.postMessage({ check: kind, text: String(text || '').slice(0, 300) }, '*');
  addEventListener('error', (e) => { if (e.message) tell('error', e.message + (e.lineno ? ` (line ${e.lineno})` : '')); });
  addEventListener('unhandledrejection', (e) => tell('error', e.reason?.message || e.reason));
  document.addEventListener('securitypolicyviolation', (e) => tell('blocked', e.blockedURI));
  for (const name of ['localStorage', 'sessionStorage']) {
    const d = {};
    Object.defineProperty(window, name, { value: { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = String(v); }, removeItem: (k) => { delete d[k]; }, clear() {} } });
  }
  Element.prototype.setPointerCapture = () => {}; // made-up taps have no real pointer to capture
  let tapped = false;
  const store = () => { if (!tapped) tell('early'); return null; };
  window.open = store;
  if (mint) {
    window.install = store;
    window.gameEnd = () => {};
    window.gameReady = () => setTimeout(() => window.gameStart && window.gameStart(), 50);
  } else {
    window.mraid = {
      open: store, getState: () => 'default', isViewable: () => true, getVersion: () => '3.0', getPlacementType: () => 'interstitial', supports: () => false,
      getMaxSize: () => ({ width: innerWidth, height: innerHeight }), getScreenSize: () => ({ width: innerWidth, height: innerHeight }),
      addEventListener: (n, f) => { if (n === 'viewableChange') setTimeout(() => f(true)); }, removeEventListener() {}, useCustomClose() {}, close() {}, setOrientationProperties() {},
    };
  }
  addEventListener('load', () => {
    tell('loaded');
    let n = 0;
    setTimeout(() => {
      tapped = true;
      const timer = setInterval(() => {
        const x = innerWidth * (.1 + .8 * ((n * 7) % 11) / 10), y = innerHeight * (.12 + .76 * ((n * 5) % 13) / 12);
        const at = document.elementFromPoint(x, y);
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          if (at) at.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, view: window }));
        }
        if (++n > 40) { clearInterval(timer); tell('done'); }
      }, 50);
    }, 1500);
  });
}

/** Plays the file for a few seconds with made-up taps and nothing allowed in from outside. */
export function testRun(frame, net, html) {
  const found = { loaded: false, early: false, errors: [], blocked: [] };
  const add = (list, text) => { if (!list.includes(text) && list.length < 5) list.push(text); };
  return new Promise((resolve) => {
    const finish = () => { clearTimeout(limit); removeEventListener('message', hear); resolve(found); };
    const hear = (e) => {
      if (e.source !== frame.contentWindow || !e.data?.check) return;
      const { check, text } = e.data;
      if (check === 'loaded') found.loaded = true;
      if (check === 'early') found.early = true;
      if (check === 'error') add(found.errors, text);
      if (check === 'blocked') add(found.blocked, text);
      if (check === 'done') finish();
    };
    const limit = setTimeout(finish, 15000);
    addEventListener('message', hear);
    const guard = `<meta http-equiv="Content-Security-Policy" content="default-src 'unsafe-inline' 'unsafe-eval' data: blob:"><script>(${harness})(${net === 'mintegral'})</script>`;
    frame.onload = null;
    // mraid.js is supplied by the ad app, so it is not an outside file.
    frame.srcdoc = html.replace(/<script src="mraid\.js"><\/script>/, '').replace(/<head[^>]*>/i, (h) => h + guard);
  });
}
