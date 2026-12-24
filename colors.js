// Picks the end card's colours from artwork: RGBA pixel arrays of the creative and of the store listing.

const luma = (c) => { const [r, g, b] = c.map((v) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return r * .2126 + g * .7152 + b * .0722; };
export const contrast = (a, b) => { const [x, y] = [luma(a), luma(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export function hue([r, g, b]) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  return ((max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360;
}

/** Average colours of the 24 hue groups, heaviest first. weigh(saturation, brightness) scores one pixel. */
function groups(pictures, weigh) {
  const all = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  for (const px of pictures) {
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 128) continue;
      const c = [px[i], px[i + 1], px[i + 2]], max = Math.max(...c);
      const w = weigh(max && (max - Math.min(...c)) / max, max / 255) / px.length; // every picture counts the same
      if (!w) continue;
      const g = all[Math.floor(hue(c) / 15) % 24];
      c.forEach((v, k) => { g[k] += v * w; });
      g[3] += w;
    }
  }
  return all.filter((g) => g[3] > 0).sort((a, b) => b[3] - a[3]).map((g) => ({ c: g.slice(0, 3).map((v) => v / g[3]), w: g[3] }));
}

/** { bg, accent } as hex, or null without any picture. */
export function pickColors(creative, listing) {
  if (!creative.length && !listing.length) return null;
  // Background: the main scene colour, not white tiles or text, darkened so white text reads well on it.
  let bg = groups(creative.length ? creative : listing, (s, v) => (s > .2 && v > .12 ? s : 0))[0]?.c || [30, 34, 42];
  while (contrast(bg, [255, 255, 255]) < 10.5) bg = bg.map((v) => v * .94);
  // Button: the strongest vivid colour that stands out from the background, from the listing's artwork first.
  const vivid = (s, v) => (s > .5 && v > .55 ? (s * v) ** 3 : 0);
  const found = [...groups(listing, vivid), ...groups(creative, vivid)].filter((g) => g.w > .002 && contrast(g.c, bg) >= 3);
  const top = found[0]?.c; // averaging dulls a colour, so bring it back to full brightness
  return { bg: hex(bg), accent: top ? hex(top.map((v) => v * 250 / Math.max(...top))) : '#fca311' };
}
