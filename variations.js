import { hue } from './colors.js';

/** Versions of the current playable for A/B testing. Each changes one thing from the original. */
export function variations(from, card, clip) {
  const list = [{ id: 'original', label: 'Original, to compare against' }];
  const add = (id, label, change) => list.push({ id, label, ...change });
  if (from === 'video') {
    const [first, second] = clip.steps;
    // Start a second before the second interaction, so the game looks nearly finished.
    const skip = second ? second.t - 1 : 0;
    if (skip >= 1 && clip.end - clip.start - skip >= 3) {
      add('late_start', 'Opening: start later, closer to the finish', { clip: { start: clip.start + skip, steps: clip.steps.slice(1).map((s) => ({ ...s, t: s.t - skip })) } });
    }
    const dare = 'Can you solve this?';
    if (first && first.text !== dare) add('challenge', `First hint: “${dare}”`, { clip: { steps: [{ ...first, text: dare }, ...clip.steps.slice(1)] } });
  }
  const now = card.shots.length < (card.style === 'gallery' ? 2 : 1) ? 'tap' : card.style;
  for (const [style, label, need] of [['tap', 'tap to open', 0], ['scratch', 'scratch to reveal', 1], ['gallery', 'swipe gallery', 2]]) {
    if (style !== now && card.shots.length >= need) add(`card_${style}`, `End card: ${label}`, { card: { style } });
  }
  const cta = card.cta.trim().toLowerCase() === 'try it now' ? 'Play now' : 'Try it now';
  add('button_text', `Button text: “${cta}”`, { card: { cta } });
  const tone = hue([1, 3, 5].map((i) => parseInt(card.accent.slice(i, i + 2), 16)));
  const green = tone > 80 && tone < 175;
  add('button_color', `Button color: ${green ? 'orange' : 'green'}`, { card: { accent: green ? '#ff7a00' : '#22c55e' } });
  return list;
}
