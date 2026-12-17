#!/usr/bin/env node
/**
 * Pull the latest full No, But Seriously Though episodes from YouTube's
 * public channel RSS feed (no API key) and merge them into episodes.json.
 *
 * Shorts stay out. Episode-labelled uploads and other non-Short videos count
 * as full episodes. If the 15-item RSS window has fewer than six, older rows
 * already in episodes.json fill the list so a short window never wipes it.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FEED_URL =
  'https://www.youtube.com/feeds/videos.xml?channel_id=UCTrw7TWzZTn3uN7phCRMxBA';
const LIMIT = 6;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = resolve(ROOT, 'data/episodes.json');
const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;

const dryRun = process.argv.includes('--dry-run');
const selfTest = process.argv.includes('--self-test');

export function decodeXml(value) {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function textTag(xml, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = xml.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`));
  return match ? decodeXml(match[1]).trim() : '';
}

function linkHref(xml) {
  const match =
    xml.match(/<link\b[^>]*\brel="alternate"[^>]*\bhref="([^"]+)"[^>]*\/?>/i) ||
    xml.match(/<link\b[^>]*\bhref="([^"]+)"[^>]*\brel="alternate"[^>]*\/?>/i);
  return match ? decodeXml(match[1]) : '';
}

export function parseFeed(xml) {
  return xml
    .split(/<entry\b/)
    .slice(1)
    .map((raw) => {
      const chunk = raw.split(/<\/entry>/)[0];
      return {
        videoId: textTag(chunk, 'yt:videoId'),
        title: textTag(chunk, 'title'),
        published: textTag(chunk, 'published'),
        url: linkHref(chunk),
        description: textTag(chunk, 'media:description'),
      };
    })
    .filter((entry) => entry.videoId && entry.title);
}

export function isShort(entry) {
  const url = entry.url || '';
  const title = entry.title || '';
  return /\/shorts\//i.test(url) || /#shorts\b/i.test(title);
}

export function matchesEpisodeLabel(title) {
  return (
    /\bNBST\s*(?:EP\.?\s*)?\d{1,4}\b/i.test(title) ||
    /(?:^|[^A-Za-z])EP\.?\s*\d{1,4}\b/i.test(title) ||
    /(?:^|[^A-Za-z])EPISODE\b/i.test(title)
  );
}

export function isFullEpisode(entry) {
  if (!VIDEO_ID.test(entry.videoId || '')) return false;
  if (!entry.title) return false;
  if (isShort(entry)) return false;
  if (matchesEpisodeLabel(entry.title)) return true;
  return Boolean(entry.url);
}

export function extractNumber(title) {
  const patterns = [
    /\bNBST\s*(?:EP\.?\s*)?(\d{1,4})\b/i,
    /(?:^|[^A-Za-z])EP\.?\s*(\d{1,4})\b/i,
    /(?:^|[^A-Za-z])EPISODE\s*(\d{1,4})\b/i,
  ];
  for (const pattern of patterns) {
    const match = title.match(pattern);
    if (match) return match[1].padStart(3, '0');
  }
  return '';
}

export function cleanTitle(title) {
  const stripped = title
    .trim()
    .replace(/^NBST\s*(?:EP\.?\s*)?\d{1,4}\s*[-–—|:]*\s*/i, '')
    .replace(/^(?:EP\.?|EPISODE)\s*\d{1,4}\s*[-–—|:]*\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || title.trim();
}

export function conciseDescription(raw) {
  if (!raw) return '';
  let text = raw.replace(/\r\n/g, '\n').trim().split(/\n\s*\n/)[0];
  text = text.replace(/https?:\/\/\S+/g, '');
  text = text.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length <= 240) return text;
  const slice = text.slice(0, 240);
  const punct = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (punct >= 80) return slice.slice(0, punct + 1).trim();
  return `${slice.replace(/[,\s]+$/, '').trim()}…`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

export function toEpisode(entry) {
  const videoId = entry.videoId;
  return {
    number: extractNumber(entry.title),
    title: cleanTitle(entry.title),
    date: formatDate(entry.published),
    duration: '',
    videoId,
    yt: `https://www.youtube.com/watch?v=${videoId}`,
    desc: conciseDescription(entry.description),
  };
}

export function normalizeEpisode(episode) {
  const videoId = String(episode.videoId || '');
  return {
    number: String(episode.number || ''),
    title: String(episode.title || ''),
    date: String(episode.date || ''),
    duration: String(episode.duration || ''),
    videoId,
    yt: VIDEO_ID.test(videoId) ? `https://www.youtube.com/watch?v=${videoId}` : String(episode.yt || ''),
    desc: String(episode.desc || ''),
  };
}

export function mergeEpisodes(fresh, existing) {
  const merged = [];
  const seen = new Set();

  for (const episode of fresh) {
    if (!VIDEO_ID.test(episode.videoId) || seen.has(episode.videoId)) continue;
    const previous = existing.find((item) => item.videoId === episode.videoId);
    merged.push(
      normalizeEpisode({
        ...episode,
        number: episode.number || previous?.number || '',
        title: episode.title || previous?.title || '',
        date: episode.date || previous?.date || '',
        duration: previous?.duration || episode.duration || '',
        desc: episode.desc || previous?.desc || '',
      }),
    );
    seen.add(episode.videoId);
  }

  for (const episode of existing) {
    if (!episode?.videoId || seen.has(episode.videoId)) continue;
    merged.push(normalizeEpisode(episode));
    seen.add(episode.videoId);
  }

  return merged.slice(0, LIMIT);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function runSelfTest() {
  const xml = `<?xml version="1.0"?>
  <feed>
    <entry>
      <yt:videoId>short123456</yt:videoId>
      <title>Tucker Carlson at a DIDDY PARTY?</title>
      <link rel="alternate" href="https://www.youtube.com/shorts/short123456"/>
      <published>2026-12-17T15:00:32+00:00</published>
      <media:group><media:description></media:description></media:group>
    </entry>
    <entry>
      <yt:videoId>oez1uBf21BU</yt:videoId>
      <title>NBST083 - If You Do It Once ft. Peyton Ruddy</title>
      <link rel="alternate" href="https://www.youtube.com/watch?v=oez1uBf21BU"/>
      <published>2026-12-16T17:15:10+00:00</published>
      <media:group><media:description>The boys are back in the basement with legendary comedian, Peyton Ruddy. We talk about Kill Tony.

Peyton Ruddy - https://www.instagram.com/pettyruddycomedy/
#standupcomedy</media:description></media:group>
    </entry>
    <entry>
      <yt:videoId>1N7sJ7-AnQg</yt:videoId>
      <title>NBST EP082 - Sit Down Pee ft. Jon Dore</title>
      <link rel="alternate" href="https://www.youtube.com/watch?v=1N7sJ7-AnQg"/>
      <published>2026-12-09T20:34:07+00:00</published>
      <media:group><media:description>With legendary writer and Canadian stand-up comedian, Jon Dore.</media:description></media:group>
    </entry>
    <entry>
      <yt:videoId>abcdefghijk</yt:videoId>
      <title>Ep. 7 - Bonus Basement</title>
      <link rel="alternate" href="https://www.youtube.com/watch?v=abcdefghijk"/>
      <published>2026-01-02T00:00:00+00:00</published>
      <media:group><media:description></media:description></media:group>
    </entry>
  </feed>`;

  const full = parseFeed(xml).filter(isFullEpisode);
  assert(full.length === 3, `expected 3 full episodes, got ${full.length}`);
  assert(full.every((entry) => !isShort(entry)), 'a short slipped through');

  const newest = toEpisode(full[0]);
  assert(newest.number === '083', `number ${newest.number}`);
  assert(newest.title === 'If You Do It Once ft. Peyton Ruddy', newest.title);
  assert(newest.date === 'Dec 16, 2026', newest.date);
  assert(
    newest.desc ===
      'The boys are back in the basement with legendary comedian, Peyton Ruddy. We talk about Kill Tony.',
    newest.desc,
  );
  assert(newest.yt === 'https://www.youtube.com/watch?v=oez1uBf21BU', newest.yt);

  const second = toEpisode(full[1]);
  assert(second.number === '082', second.number);
  assert(second.title === 'Sit Down Pee ft. Jon Dore', second.title);

  const labeled = toEpisode(full[2]);
  assert(labeled.number === '007', labeled.number);
  assert(labeled.title === 'Bonus Basement', labeled.title);
  assert(matchesEpisodeLabel('Episode 12 with a guest'), 'Episode label missed');

  const existing = [
    { ...newest, title: 'Kept curated title', duration: '46 min', desc: 'Kept desc' },
    {
      number: '081',
      title: 'Older one',
      date: 'Dec 3, 2026',
      duration: '1 hr 3 min',
      videoId: 'J5Ikd9_0MX8',
      yt: 'https://www.youtube.com/watch?v=J5Ikd9_0MX8',
      desc: 'Stay put',
    },
    {
      number: '080',
      title: 'Older two',
      date: 'Nov 25, 2026',
      duration: '1 hr 7 min',
      videoId: 'PeeqC-9R7ik',
      yt: 'https://www.youtube.com/watch?v=PeeqC-9R7ik',
      desc: 'Stay put',
    },
    {
      number: '079',
      title: 'Older three',
      date: 'Nov 20, 2026',
      duration: '1 hr 5 min',
      videoId: '-6gs0BDgtAU',
      yt: 'https://www.youtube.com/watch?v=-6gs0BDgtAU',
      desc: 'Hyphen id',
    },
    {
      number: '078',
      title: 'Older four',
      date: 'Nov 12, 2026',
      duration: '1 hr 8 min',
      videoId: 'FzLxygQtrTc',
      yt: 'https://www.youtube.com/watch?v=FzLxygQtrTc',
      desc: 'Stay put',
    },
    {
      number: '077',
      title: 'Should drop when a new episode arrives',
      date: 'Nov 1, 2026',
      duration: '1 hr',
      videoId: 'zzzzzzzzzzz',
      yt: 'https://www.youtube.com/watch?v=zzzzzzzzzzz',
      desc: 'Drop me',
    },
  ];

  const refreshed = mergeEpisodes([toEpisode(full[0])], existing);
  assert(refreshed[0].videoId === 'oez1uBf21BU', 'refreshed episode should lead');
  assert(refreshed[0].duration === '46 min', 'duration should survive the RSS merge');
  assert(refreshed[0].title === 'If You Do It Once ft. Peyton Ruddy', 'RSS title should refresh');
  assert(refreshed.some((episode) => episode.videoId === 'zzzzzzzzzzz'), 'a refresh should not drop history');

  const brandNew = toEpisode({
    videoId: 'NEWVIDEO111',
    title: 'NBST084 - Brand New',
    published: '2026-12-20T00:00:00+00:00',
    url: 'https://www.youtube.com/watch?v=NEWVIDEO111',
    description: 'Fresh episode.',
  });
  const merged = mergeEpisodes([brandNew], existing);
  assert(merged.length === 6, `merge length ${merged.length}`);
  assert(merged[0].videoId === 'NEWVIDEO111', 'brand new episode should lead');
  assert(merged[0].number === '084', merged[0].number);
  assert(merged.at(-1).videoId === 'FzLxygQtrTc', 'oldest in-window episode should remain');
  assert(!merged.some((episode) => episode.videoId === 'zzzzzzzzzzz'), 'seventh episode should roll off');

  const kept = mergeEpisodes([], existing);
  assert(kept.length === 6, 'empty RSS window should keep the existing six');
  assert(kept[0].title === 'Kept curated title', 'empty RSS should not rewrite titles');

  console.log('Self-test passed.');
}

async function readExisting() {
  try {
    const text = await readFile(DATA_PATH, 'utf8');
    const data = JSON.parse(text);
    if (!Array.isArray(data)) throw new Error('episodes.json must be an array');
    return data;
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function main() {
  const response = await fetch(FEED_URL, {
    signal: AbortSignal.timeout(20000),
    headers: {
      accept: 'application/atom+xml, application/xml, text/xml',
      'user-agent': 'nbst-episode-updater/1.0',
    },
  });
  if (!response.ok) {
    throw new Error(`YouTube RSS responded ${response.status}`);
  }

  const xml = await response.text();
  const entries = parseFeed(xml);
  const fresh = entries.filter(isFullEpisode).map(toEpisode);
  const existing = await readExisting();
  const next = mergeEpisodes(fresh, existing);

  if (next.length === 0) {
    throw new Error('Refusing to write an empty episode list.');
  }

  console.log(
    `Fetched ${entries.length} RSS entries, ${fresh.length} full episode${fresh.length === 1 ? '' : 's'}.`,
  );
  for (const episode of next) {
    console.log(`- ${episode.number || '???'} ${episode.title} (${episode.videoId})`);
  }

  const nextText = `${JSON.stringify(next, null, 2)}\n`;
  const currentText = await readFile(DATA_PATH, 'utf8').catch(() => '');
  if (nextText === currentText) {
    console.log('episodes.json already up to date.');
    return;
  }

  if (dryRun) {
    console.log('Dry run: episodes.json would change. Not writing.');
    return;
  }

  await writeFile(DATA_PATH, nextText);
  console.log('Wrote data/episodes.json');
}

if (selfTest) {
  runSelfTest();
} else {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
