// Google Play blocks other web pages from reading it, so a free reader service (r.jina.ai) fetches the page.
// shortcut: depends on that service's free limits, run a small proxy if it starts refusing.
export function parseStoreUrl(input) {
  let u;
  try { u = new URL(input.trim()); } catch { throw new Error('Paste a full App Store or Google Play link.'); }
  if (u.hostname === 'play.google.com') {
    const id = u.searchParams.get('id');
    if (!/^[\w.]+$/.test(id || '')) throw new Error('This Google Play link has no app id.');
    const url = `https://play.google.com/store/apps/details?id=${id}`;
    return { store: 'google', url, fetchUrl: `https://r.jina.ai/${url}&hl=en` };
  }
  if (u.hostname === 'apps.apple.com' || u.hostname === 'itunes.apple.com') {
    const id = u.pathname.match(/\/id(\d+)/)?.[1];
    if (!id) throw new Error('This App Store link has no app id.');
    const country = u.pathname.match(/^\/([a-z]{2})\//)?.[1] || 'us';
    return { store: 'apple', url: `https://apps.apple.com/${country}/app/id${id}`, fetchUrl: `https://itunes.apple.com/lookup?id=${id}&country=${country}` };
  }
  throw new Error('Only App Store and Google Play links can be loaded. For other apps, fill in the end card by hand.');
}

// First full sentence, or as many whole words as fit.
const firstLine = (s = '') => {
  const line = s.trim().split('\n')[0];
  return line.match(/^.{10,90}?[.!?](?=\s|$)/)?.[0] || (line.length <= 80 ? line : line.slice(0, 80).replace(/\s+\S*$/, ''));
};

export function parseApple(data) {
  const r = data.results?.[0];
  if (!r) throw new Error('App not found in this App Store country.');
  const shots = r.screenshotUrls?.length ? r.screenshotUrls : r.ipadScreenshotUrls || [];
  return {
    name: r.trackName,
    tagline: firstLine(r.description),
    rating: Math.round((r.averageUserRating || 0) * 10) / 10,
    icon: r.artworkUrl512 || r.artworkUrl100,
    shots: shots.map((s) => s.replace(/\/\d+x\d+bb\./, '/900x900bb.')),
  };
}

export function parsePlayPage(html) {
  const ld = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => { try { return JSON.parse(m[1]); } catch { return {}; } })
    .find((d) => d['@type'] === 'SoftwareApplication');
  if (!ld) throw new Error('Could not read this Google Play page. Fill in the end card by hand.');
  const shots = (html.match(/<img[^>]*alt="Screenshot[^>]*>/g) || [])
    .map((t) => t.match(/\ssrc="([^"=]+)/)?.[1]).filter(Boolean);
  return {
    name: ld.name,
    tagline: firstLine(ld.description),
    rating: Math.round((ld.aggregateRating?.ratingValue || 0) * 10) / 10,
    icon: `${ld.image}=s512`,
    shots: [...new Set(shots)].map((s) => `${s}=w900-h900`),
  };
}

async function get(url, headers) {
  let res;
  try { res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) }); }
  catch { throw new Error('The store could not be reached. Check the internet connection and try again.'); }
  if (res.status === 429) throw new Error('Too many Google Play lookups. Wait a minute and try again.');
  if (!res.ok) throw new Error(res.status === 404 ? 'App not found in the store.' : `The store answered with error ${res.status}.`);
  return res;
}

/** Name, tagline, rating, link, and the icon and screenshots as blobs (icon is null when it cannot be loaded). */
export async function loadApp(input) {
  const ref = parseStoreUrl(input);
  const app = ref.store === 'apple'
    ? parseApple(await (await get(ref.fetchUrl)).json())
    : parsePlayPage(await (await get(ref.fetchUrl, { 'x-return-format': 'html' })).text());
  // One at a time with a retry: Google refuses several image downloads at once.
  const images = [];
  for (const u of [app.icon, ...app.shots.slice(0, 5)]) {
    const load = async () => (await get(u)).blob();
    images.push(await load().catch(() => new Promise((ok) => { setTimeout(ok, 1500); }).then(load)).catch(() => null));
  }
  const [icon, ...shots] = images;
  return { ...app, url: ref.url, icon, shots: shots.filter(Boolean) };
}
