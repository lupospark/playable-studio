import { findTaps, pickTaps } from './hand.js';

const once = (el, name) => new Promise((ok, no) => { el.addEventListener(name, ok, { once: true }); el.addEventListener('error', () => no(new Error('This video could not be read. Try an MP4 file.')), { once: true }); });

async function open(blob) {
  const v = document.createElement('video');
  v.playsInline = true; v.preload = 'auto';
  const ready = once(v, 'loadeddata');
  v.src = URL.createObjectURL(blob);
  await ready;
  return v;
}

const step = ({ t, x, y }) => ({ t: Math.round(t * 10) / 10, x, y, type: 'tap', text: 'Tap!' });

/** Finds where the player taps. hand is true when it followed a pointing hand, false when it only guessed from movement. */
export async function suggestSteps(blob, start, end, count, progress = () => {}) {
  const v = await open(blob);
  const w = 90, h = Math.round(w * v.videoHeight / v.videoWidth);
  const small = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  const every = Math.max(.1, (end - start) / 600);
  const shots = [];
  for (let t = 0; t < end - start - .5; t += every) {
    const seeked = once(v, 'seeked');
    v.currentTime = start + t + .01;
    await seeked;
    small.drawImage(v, 0, 0, w, h);
    shots.push({ t, px: small.getImageData(0, 0, w, h).data });
    progress(t / (end - start));
  }
  const taps = pickTaps(findTaps(shots, w, h), count, end - start);
  if (taps.length) { URL.revokeObjectURL(v.src); return { steps: taps.map((a) => ({ ...step(a), hand: true })), hand: true }; }

  // No hand: in each equal part of the clip, take the moment just before the biggest change on screen.
  const W = 24, H = 40, c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = c.getContext('2d', { willReadFrequently: true });
  const found = [];
  let prev = null;
  const gap = Math.max(0.5, (end - start) / 60);
  for (let t = start; t < end - 1; t += gap) {
    const seeked = once(v, 'seeked');
    v.currentTime = t + 0.01;
    await seeked;
    g.drawImage(v, 0, 0, W, H);
    const now = g.getImageData(0, 0, W, H).data;
    if (prev) {
      let sum = 0;
      const cells = new Array(60).fill(0); // 6 x 10 blocks of 4 x 4 pixels
      for (let i = 0; i < W * H; i++) {
        const d = Math.abs(now[i * 4] - prev[i * 4]) + Math.abs(now[i * 4 + 1] - prev[i * 4 + 1]) + Math.abs(now[i * 4 + 2] - prev[i * 4 + 2]);
        if (d < 60) continue;
        sum += d; cells[Math.floor(i / W / 4) * 6 + Math.floor(i % W / 4)] += d;
      }
      const top = cells.indexOf(Math.max(...cells));
      if (sum) found.push({ t: t - gap - start, sum, x: (top % 6 + .5) / 6, y: (Math.floor(top / 6) + .5) / 10 });
    }
    prev = now;
  }
  URL.revokeObjectURL(v.src);
  const picked = [];
  for (let i = 0; i < count; i++) {
    const part = (end - start) / count;
    const best = found.filter((f) => f.t >= Math.max(.3, i * part) && f.t < (i + 1) * part && f.t - (picked.at(-1)?.t ?? -9) >= 1).sort((a, b) => b.sum - a.sum)[0];
    if (best) picked.push(best);
  }
  return { steps: picked.map(step), hand: false };
}

/** Trims and shrinks the clip in real time so that it fits in maxBytes. */
export async function encode(blob, start, end, maxBytes, progress) {
  const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus'].find((t) => MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error('This browser cannot compress video. Use a current Chrome, Edge or Safari.');
  const v = await open(blob);
  const k = Math.min(1, 720 / Math.min(v.videoWidth, v.videoHeight), 1280 / Math.max(v.videoWidth, v.videoHeight));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(v.videoWidth * k / 2) * 2, height: Math.round(v.videoHeight * k / 2) * 2 });
  const g = c.getContext('2d');
  if (start) { const s = once(v, 'seeked'); v.currentTime = start; await s; }
  const audio = new AudioContext();
  const out = audio.createMediaStreamDestination();
  audio.createMediaElementSource(v).connect(out);
  const stream = new MediaStream([...c.captureStream(30).getTracks(), ...out.stream.getTracks()]);
  const total = maxBytes * 8 / (end - start) * 0.85;
  const rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 64000, videoBitsPerSecond: Math.round(Math.min(2.5e6, Math.max(150000, total - 64000))) });
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const stopped = once(rec, 'stop');
  const draw = () => g.drawImage(v, 0, 0, c.width, c.height);
  draw();
  try {
    await audio.resume();
    rec.start();
    await v.play();
    await new Promise((done) => {
      const timer = setInterval(() => {
        draw();
        progress(Math.min(1, (v.currentTime - start) / (end - start)));
        if (v.ended || v.currentTime >= end) { clearInterval(timer); done(); }
      }, 1000 / 30);
    });
  } finally {
    v.pause();
    if (rec.state !== 'inactive') rec.stop();
    audio.close();
    URL.revokeObjectURL(v.src);
  }
  await stopped;
  return new Blob(parts, { type: type.split(';')[0] });
}

/** Evenly spaced stills: a canvas for cutting out artwork and a JPEG to send. */
export async function frames(blob, start, end, count, size = 1100) {
  const v = await open(blob);
  const k = Math.min(1, size / Math.max(v.videoWidth, v.videoHeight));
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = start + (end - start) * (i + .5) / count;
    const seeked = once(v, 'seeked');
    v.currentTime = t;
    await seeked;
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
    canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
    out.push({ t: t - start, w: canvas.width, h: canvas.height, canvas, data: canvas.toDataURL('image/jpeg', .8).split(',')[1] });
  }
  URL.revokeObjectURL(v.src);
  return out;
}
