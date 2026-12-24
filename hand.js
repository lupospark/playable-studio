// Finds taps in gameplay that shows a pointing hand: the hand rests, and the picture around its fingertip changes.
// shortcut: knows skin-coloured hands pointing up, add other pointers when someone has a clip with one.

const skin = (r, g, b) => r > 215 && r - g > 22 && r - g < 85 && g - b > 12 && g - b < 75;

/** The biggest skin-coloured patch: { x, y } of its top (the fingertip) and its box, or null. */
export function findHand(px, W, H) {
  const seen = new Uint8Array(W * H);
  let best = null;
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || !skin(px[i * 4], px[i * 4 + 1], px[i * 4 + 2])) continue;
    const todo = [i], tip = [];
    seen[i] = 1;
    let size = 0, x0 = W, x1 = 0, y1 = 0;
    const top = Math.floor(i / W); // rows are scanned from the top, so the first pixel is in the top row
    while (todo.length) {
      const p = todo.pop(), x = p % W, y = Math.floor(p / W);
      size++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      if (y <= top + 1) tip.push(x);
      for (const q of [x > 0 && p - 1, x < W - 1 && p + 1, y > 0 && p - W, y < H - 1 && p + W]) {
        if (q === false || seen[q] || !skin(px[q * 4], px[q * 4 + 1], px[q * 4 + 2])) continue;
        seen[q] = 1; todo.push(q);
      }
    }
    if (!best || size > best.size) best = { size, x: tip.reduce((a, b) => a + b) / tip.length, y: top, x0, x1, y1 };
  }
  return best && best.size > W * H * .004 && best.size < W * H * .15 ? best : null;
}

/** shots: [{ t, px }] in time order. Returns [{ t, x, y, score }], x and y as fractions; empty without a hand. */
export function findTaps(shots, W, H) {
  const hands = shots.map((s) => findHand(s.px, W, H));
  const near = W * .11, still = W * .03;
  const scores = shots.map((s, i) => {
    const a = hands[i], b = hands[i + 1];
    if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > still) return 0;
    let n = 0;
    const next = shots[i + 1].px;
    for (let y = Math.max(0, Math.round(a.y - near)); y < Math.min(H, a.y + near); y++) {
      for (let x = Math.max(0, Math.round(a.x - near)); x < Math.min(W, a.x + near); x++) {
        if ([a, b].some((h) => x >= h.x - 3 && x <= h.x1 + 2 && y >= h.y - 2)) continue; // the hand itself
        const p = (y * W + x) * 4;
        if (Math.abs(s.px[p] - next[p]) + Math.abs(s.px[p + 1] - next[p + 1]) + Math.abs(s.px[p + 2] - next[p + 2]) > 70) n++;
      }
    }
    return n / (near * near * 4);
  });
  if (hands.filter(Boolean).length < shots.length * .2) return [];
  const taps = [];
  let from = null, moved = true;
  scores.forEach((score, i) => {
    const h = hands[i];
    if (h && from && Math.hypot(h.x - from.x, h.y - from.y) > W * .08) moved = true;
    if (moved && score > .07) {
      taps.push({ t: shots[i].t, x: (h.x + .5) / W, y: (h.y + .5) / H, score });
      from = h; moved = false;
    } else if (!moved) taps.at(-1).score += score; // a bigger result makes a better moment to pause on
  });
  return taps;
}

/** The count best taps, spread over the clip, with an early first one when there is one. */
export function pickTaps(taps, count, length) {
  const picked = [];
  const add = (list) => {
    const best = list.filter((a) => picked.every((b) => Math.abs(a.t - b.t) >= 1)).sort((a, b) => b.score - a.score)[0];
    if (best) picked.push(best);
    return best;
  };
  const part = length / count;
  for (let i = 0; i < count; i++) {
    const list = taps.filter((a) => a.t >= i * part && a.t < (i + 1) * part);
    if (i || !add(list.filter((a) => a.t < 5))) add(list);
  }
  while (picked.length < count && add(taps));
  return picked.sort((a, b) => a.t - b.t);
}
