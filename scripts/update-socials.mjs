#!/usr/bin/env node
/**
 * Refresh public social counts into data/socials.json.
 *
 * YouTube subscribers and views come from the Data API when YOUTUBE_API_KEY is
 * set, otherwise from the public channel pages. Episode count comes from the
 * latest numbered episode in data/episodes.json and YouTube RSS titles.
 * Facebook and TikTok are best-effort public reads. Instagram stays manual.
 *
 * A blocked or failed platform never zeroes, blanks, or drops the last known
 * good count. The workflow exits 0 unless socials.json itself cannot be read.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = resolve(ROOT, 'data/socials.json');
const EPISODES_PATH = resolve(ROOT, 'data/episodes.json');

const YOUTUBE_CHANNEL_ID = 'UCTrw7TWzZTn3uN7phCRMxBA';
const YOUTUBE_ABOUT_URL = 'https://www.youtube.com/@nobutseriouslythoughpodcast/about';
const YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/@nobutseriouslythoughpodcast';
const YOUTUBE_RSS_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${YOUTUBE_CHANNEL_ID}`;
const FACEBOOK_URL = 'https://www.facebook.com/p/No-But-Seriously-Though-61574437783732/';
const FACEBOOK_PLUGIN_URL =
  'https://www.facebook.com/plugins/page.php?href=' +
  encodeURIComponent(FACEBOOK_URL) +
  '&tabs=timeline&width=340&height=130&small_header=false&adapt_container_width=true&hide_cover=false&show_facepile=false';
const TIKTOK_URL = 'https://www.tiktok.com/@nobutseriouslythoughpod';

const BROWSER_HEADERS = {
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
  'accept-language': 'en-US,en;q=0.9',
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const dryRun = process.argv.includes('--dry-run');
const selfTest = process.argv.includes('--self-test');

export function positiveInt(value) {
  const number = typeof value === 'string' ? Number(value.replace(/,/g, '')) : Number(value);
  if (!Number.isFinite(number)) return 0;
  const rounded = Math.round(number);
  return rounded > 0 ? rounded : 0;
}

function stripTrailingZeros(value) {
  return String(value).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

export function formatFollowers(count) {
  const n = positiveInt(count);
  if (!n) return '';
  if (n >= 1_000_000) {
    const millions = n / 1_000_000;
    const digits = millions >= 10 ? 1 : 2;
    return `${stripTrailingZeros(millions.toFixed(digits))}M`;
  }
  if (n >= 10_000) {
    const thousands = Math.round((n / 1000) * 10) / 10;
    return `${stripTrailingZeros(thousands.toFixed(1))}K`;
  }
  if (n >= 1000) {
    const thousands = Math.round((n / 1000) * 100) / 100;
    return `${stripTrailingZeros(thousands.toFixed(2))}K`;
  }
  return String(n);
}

export function formatTotalAudience(count) {
  const n = positiveInt(count);
  if (!n) return '';
  if (n >= 1000) return `${Math.floor(n / 1000)}K+`;
  return `${n}+`;
}

export function formatViews(count) {
  const n = positiveInt(count);
  if (!n) return '';
  if (n >= 1_000_000) {
    const millions = Math.floor(n / 100_000) / 10;
    return `${stripTrailingZeros(millions.toFixed(1))}M+`;
  }
  if (n >= 1000) return `${Math.floor(n / 1000)}K+`;
  return `${n}+`;
}

export function formatEpisodes(count) {
  const n = positiveInt(count);
  return n ? `${n}+` : '';
}

export function totalAudience(data) {
  return (
    positiveInt(data?.facebook?.count) +
    positiveInt(data?.instagram?.count) +
    positiveInt(data?.tiktok?.count) +
    positiveInt(data?.youtube?.subscribers)
  );
}

export function parseCompactCount(raw) {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;

  const exact = text.replace(/,/g, '').match(/^(\d+)$/);
  if (exact) {
    const value = positiveInt(exact[1]);
    return value ? { value, exact: true, display: exact[1] } : null;
  }

  const compact = text.replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*([KMB])\+?$/i);
  if (!compact) return null;

  const amount = Number(compact[1]);
  const unit = compact[2].toUpperCase();
  const multiplier = unit === 'B' ? 1_000_000_000 : unit === 'M' ? 1_000_000 : 1000;
  const decimals = compact[1].includes('.') ? compact[1].split('.')[1].length : 0;
  const value = positiveInt(amount * multiplier);
  if (!value) return null;
  return {
    value,
    exact: false,
    display: `${compact[1]}${unit}`,
    unit: multiplier,
    decimals,
  };
}

export function formattedCountCompatible(parsed, previous) {
  const last = positiveInt(previous);
  if (!parsed || !last) return false;
  if (parsed.exact) return parsed.value === last;
  if (parsed.unit) {
    const letter = parsed.unit === 1_000_000_000 ? 'B' : parsed.unit === 1_000_000 ? 'M' : 'K';
    const amount = last / parsed.unit;
    const display = parsed.decimals
      ? `${amount.toFixed(parsed.decimals)}${letter}`
      : `${Math.floor(amount)}${letter}`;
    return parsed.display === display;
  }
  // TikTok sometimes exposes a count rounded to the nearest hundred.
  return Math.abs(parsed.value - last) < 100;
}

export function chooseCount(parsed, previous) {
  const last = positiveInt(previous);
  if (!parsed || !positiveInt(parsed.value)) return last;
  if (parsed.exact) return parsed.value;
  if (last && formattedCountCompatible(parsed, last)) return last;
  return parsed.value;
}

function firstMatch(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1];
  }
  return '';
}

export function parseYouTubeApi(payload) {
  const stats = payload?.items?.[0]?.statistics;
  if (!stats) return null;
  const subscribers = stats.hiddenSubscriberCount ? 0 : positiveInt(stats.subscriberCount);
  const views = positiveInt(stats.viewCount);
  if (!subscribers && !views) return null;
  return { subscribers, views, source: 'api' };
}

export function parseYouTubeHtml(html) {
  const text = String(html || '');
  const subscribersExact = positiveInt(
    firstMatch(text, [
      /"userInteractionCount"\s*:\s*"(\d+)"/,
      /"subscriberCount"\s*:\s*"(\d+)"/,
      /"subscriberCount"\s*:\s*(\d+)/,
    ]),
  );
  const viewsExact = positiveInt(
    firstMatch(text, [/"viewCountText"\s*:\s*"([\d,]+)\s+views"/i]),
  );
  const subscribersCompact = parseCompactCount(
    firstMatch(text, [/"subscriberCountText"\s*:\s*"([^"]+)"/i, /([\d.]+[KMB])\s+subscribers/i]).replace(
      /\s+subscribers/i,
      '',
    ),
  );

  const subscribers = subscribersExact || subscribersCompact?.value || 0;
  const views = viewsExact || 0;
  if (!subscribers && !views) return null;
  return {
    subscribers,
    views,
    subscribersParsed: subscribersExact
      ? { value: subscribersExact, exact: true }
      : subscribersCompact,
    viewsParsed: viewsExact ? { value: viewsExact, exact: true } : null,
    source: 'html',
  };
}

export function parseTikTokHtml(html) {
  const text = String(html || '');
  const missingAccount =
    /"statusCode"\s*:\s*10221/.test(text) ||
    (!/"uniqueId"\s*:\s*"nobutseriouslythoughpod"/.test(text) &&
      /Couldn['’]t find this account/i.test(text));
  if (missingAccount) return null;

  const exact = positiveInt(
    firstMatch(text, [
      /"statsV2"\s*:\s*\{[^}]*"followerCount"\s*:\s*"(\d+)"/,
      /"followerCount"\s*:\s*"(\d+)"/,
    ]),
  );
  if (exact) return { value: exact, exact: true };

  const rounded = positiveInt(firstMatch(text, [/"followerCount"\s*:\s*(\d+)/]));
  if (rounded) {
    return { value: rounded, exact: rounded % 100 !== 0, display: String(rounded) };
  }

  const compact = parseCompactCount(firstMatch(text, [/([\d.]+[KMB])\s+Followers/i]).replace(/\s+Followers/i, ''));
  return compact;
}

export function parseFacebookHtml(html) {
  const text = String(html || '');
  if (/login\/\?next=/i.test(text) && text.length < 5000) return null;

  const exact = positiveInt(
    firstMatch(text, [
      /"followerCount"\s*:\s*"?(\d{4,})"?/,
      /"follower_count"\s*:\s*"?(\d+)"?/,
      /([\d,]+)\s+followers/i,
      /([\d,]+)\s+people follow this/i,
    ]),
  );
  if (exact) return { value: exact, exact: true };

  const formatted = firstMatch(text, [
    /"followerCountFormatted"\s*:\s*"([^"]+)"/,
    /([\d.]+[KMB])\s+followers/i,
  ]);
  return parseCompactCount(formatted.replace(/\s+followers/i, ''));
}

export function maxEpisodeNumber(episodes, rssXml = '') {
  let max = 0;
  if (Array.isArray(episodes)) {
    for (const episode of episodes) {
      const fromField = positiveInt(episode?.number);
      if (fromField > max) max = fromField;
      const fromTitle = episodeNumberFromTitle(episode?.title || '');
      if (fromTitle > max) max = fromTitle;
    }
  }
  for (const title of String(rssXml).matchAll(/<title>([^<]+)<\/title>/g)) {
    const number = episodeNumberFromTitle(decodeXml(title[1]));
    if (number > max) max = number;
  }
  return max;
}

export function episodeNumberFromTitle(title) {
  const patterns = [
    /\bNBST\s*(?:EP\.?\s*)?(\d{1,4})\b/i,
    /(?:^|[^A-Za-z])EP\.?\s*(\d{1,4})\b/i,
    /(?:^|[^A-Za-z])EPISODE\s*(\d{1,4})\b/i,
  ];
  for (const pattern of patterns) {
    const match = String(title).match(pattern);
    if (match) return positiveInt(match[1]);
  }
  return 0;
}

function decodeXml(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function applyDisplay(data) {
  const next = structuredClone(data);
  next.facebook.display = formatFollowers(next.facebook.count) || next.facebook.display;
  next.instagram.display = next.instagram.display || formatFollowers(next.instagram.count);
  next.tiktok.display = formatFollowers(next.tiktok.count) || next.tiktok.display;
  next.youtube.subscribersDisplay =
    formatFollowers(next.youtube.subscribers) || next.youtube.subscribersDisplay;
  next.youtube.viewsDisplay = formatViews(next.youtube.views) || next.youtube.viewsDisplay;
  next.episodes.display = formatEpisodes(next.episodes.count) || next.episodes.display;
  return next;
}

export function numbersChanged(before, after) {
  return (
    positiveInt(before?.facebook?.count) !== positiveInt(after?.facebook?.count) ||
    positiveInt(before?.instagram?.count) !== positiveInt(after?.instagram?.count) ||
    positiveInt(before?.tiktok?.count) !== positiveInt(after?.tiktok?.count) ||
    positiveInt(before?.youtube?.subscribers) !== positiveInt(after?.youtube?.subscribers) ||
    positiveInt(before?.youtube?.views) !== positiveInt(after?.youtube?.views) ||
    positiveInt(before?.episodes?.count) !== positiveInt(after?.episodes?.count)
  );
}

export function mergeSocials(current, updates) {
  const next = structuredClone(current);

  if (updates.facebook) {
    next.facebook.count = chooseCount(updates.facebook, current.facebook.count) || current.facebook.count;
  }
  if (updates.tiktok) {
    next.tiktok.count = chooseCount(updates.tiktok, current.tiktok.count) || current.tiktok.count;
  }
  if (updates.youtube) {
    if (updates.youtube.subscribersParsed) {
      next.youtube.subscribers =
        chooseCount(updates.youtube.subscribersParsed, current.youtube.subscribers) ||
        current.youtube.subscribers;
    } else if (positiveInt(updates.youtube.subscribers)) {
      next.youtube.subscribers = positiveInt(updates.youtube.subscribers);
    }
    if (updates.youtube.viewsParsed) {
      next.youtube.views =
        chooseCount(updates.youtube.viewsParsed, current.youtube.views) || current.youtube.views;
    } else if (positiveInt(updates.youtube.views)) {
      next.youtube.views = positiveInt(updates.youtube.views);
    }
  }
  if (positiveInt(updates.episodes) > positiveInt(current.episodes.count)) {
    next.episodes.count = positiveInt(updates.episodes);
  } else if (!positiveInt(next.episodes.count) && positiveInt(updates.episodes)) {
    next.episodes.count = positiveInt(updates.episodes);
  }

  next.facebook.count = positiveInt(next.facebook.count) || current.facebook.count;
  next.instagram.count = positiveInt(next.instagram.count) || current.instagram.count;
  next.tiktok.count = positiveInt(next.tiktok.count) || current.tiktok.count;
  next.youtube.subscribers = positiveInt(next.youtube.subscribers) || current.youtube.subscribers;
  next.youtube.views = positiveInt(next.youtube.views) || current.youtube.views;
  next.episodes.count = positiveInt(next.episodes.count) || current.episodes.count;

  return applyDisplay(next);
}

async function fetchText(url, headers = BROWSER_HEADERS) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers,
    redirect: 'follow',
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return response.text();
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function refreshYouTube() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (apiKey) {
    try {
      const url =
        'https://www.googleapis.com/youtube/v3/channels?part=statistics' +
        `&id=${YOUTUBE_CHANNEL_ID}&key=${encodeURIComponent(apiKey)}`;
      const payload = JSON.parse(await fetchText(url, { accept: 'application/json' }));
      const parsed = parseYouTubeApi(payload);
      if (parsed) {
        console.log(
          `YouTube API: ${parsed.subscribers || 'n/a'} subscribers, ${parsed.views || 'n/a'} views.`,
        );
        return {
          subscribers: parsed.subscribers,
          views: parsed.views,
          subscribersParsed: parsed.subscribers ? { value: parsed.subscribers, exact: true } : null,
          viewsParsed: parsed.views ? { value: parsed.views, exact: true } : null,
        };
      }
      console.log('YouTube API returned no usable statistics; falling back to public pages.');
    } catch (error) {
      console.log(`YouTube API failed (${error.message}); falling back to public pages.`);
    }
  } else {
    console.log('No YOUTUBE_API_KEY set; reading public YouTube channel pages.');
  }

  for (const url of [YOUTUBE_ABOUT_URL, YOUTUBE_CHANNEL_URL]) {
    try {
      const parsed = parseYouTubeHtml(await fetchText(url));
      if (parsed) {
        console.log(
          `YouTube page: ${parsed.subscribers || 'n/a'} subscribers, ${parsed.views || 'n/a'} views.`,
        );
        return parsed;
      }
    } catch (error) {
      console.log(`YouTube page ${url} failed (${error.message}).`);
    }
  }

  console.log('YouTube refresh failed; keeping last known subscriber and view counts.');
  return null;
}

async function refreshTikTok() {
  try {
    const parsed = parseTikTokHtml(await fetchText(TIKTOK_URL));
    if (parsed) {
      console.log(`TikTok: ${parsed.exact ? parsed.value : parsed.display || parsed.value}.`);
      return parsed;
    }
    console.log('TikTok page had no usable follower count; keeping last known count.');
  } catch (error) {
    console.log(`TikTok refresh failed (${error.message}); keeping last known count.`);
  }
  return null;
}

async function refreshFacebook() {
  for (const url of [FACEBOOK_PLUGIN_URL, FACEBOOK_URL]) {
    try {
      const parsed = parseFacebookHtml(await fetchText(url));
      if (parsed) {
        console.log(`Facebook: ${parsed.exact ? parsed.value : parsed.display || parsed.value}.`);
        return parsed;
      }
    } catch (error) {
      console.log(`Facebook ${url} failed (${error.message}).`);
    }
  }
  console.log('Facebook refresh failed; keeping last known count.');
  return null;
}

async function refreshEpisodes() {
  let episodes = [];
  try {
    episodes = await readJson(EPISODES_PATH);
  } catch (error) {
    console.log(`Could not read episodes.json (${error.message}).`);
  }

  let rssXml = '';
  try {
    rssXml = await fetchText(YOUTUBE_RSS_URL, {
      accept: 'application/atom+xml, application/xml, text/xml',
      'user-agent': 'nbst-socials-updater/1.0',
    });
  } catch (error) {
    console.log(`YouTube RSS failed (${error.message}); using episodes.json only.`);
  }

  const count = maxEpisodeNumber(episodes, rssXml);
  if (count) console.log(`Episodes: ${count}+.`);
  else console.log('Episode count unavailable; keeping last known count.');
  return count;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function runSelfTest() {
  assert(formatFollowers(105548) === '105.5K', formatFollowers(105548));
  assert(formatFollowers(31848) === '31.8K', formatFollowers(31848));
  assert(formatFollowers(3420) === '3.42K', formatFollowers(3420));
  assert(formatTotalAudience(200875) === '200K+', formatTotalAudience(200875));
  assert(formatViews(1904306) === '1.9M+', formatViews(1904306));
  assert(formatEpisodes(84) === '84+', formatEpisodes(84));

  const youtubeHtml = `
    "subscriberCountText":"3.42K subscribers","viewCountText":"1,904,306 views"
    "userInteractionCount":"3420"
  `;
  const youtube = parseYouTubeHtml(youtubeHtml);
  assert(youtube.subscribers === 3420, `youtube subs ${youtube.subscribers}`);
  assert(youtube.views === 1904306, `youtube views ${youtube.views}`);

  const api = parseYouTubeApi({
    items: [{ statistics: { subscriberCount: '3420', viewCount: '1904306' } }],
  });
  assert(api.subscribers === 3420 && api.views === 1904306, 'youtube api parse');

  const tiktok = parseTikTokHtml(
    '"uniqueId":"nobutseriouslythoughpod","stats":{"followerCount":31800},"statsV2":{"followerCount":"31845"}',
  );
  assert(tiktok.exact && tiktok.value === 31845, `tiktok ${JSON.stringify(tiktok)}`);
  assert(parseTikTokHtml('Couldn\'t find this account') == null, 'missing tiktok account');
  assert(
    parseTikTokHtml(
      'Couldn\'t find this account "uniqueId":"nobutseriouslythoughpod","statsV2":{"followerCount":"31845"}',
    )?.value === 31845,
    'tiktok bundle error copy should not hide a real profile',
  );

  const facebook = parseFacebookHtml('"followerCountFormatted":"105K"');
  assert(facebook && facebook.exact === false && facebook.value === 105000, 'facebook compact');
  assert(chooseCount(facebook, 105548) === 105548, 'facebook 105K should keep 105548');
  assert(chooseCount(parseCompactCount('106K'), 105548) === 106000, 'facebook 106K should move');
  assert(
    chooseCount({ value: 31800, exact: false }, 31848) === 31848,
    'rounded tiktok count should keep last exact value',
  );

  const current = {
    facebook: { count: 105548, display: '105.5K' },
    instagram: { count: 60059, display: '60K', manual: true },
    tiktok: { count: 31848, display: '31.8K' },
    youtube: { subscribers: 3420, views: 1904306 },
    episodes: { count: 84 },
  };
  const preserved = mergeSocials(current, {});
  assert(preserved.facebook.count === 105548, 'facebook preserved');
  assert(preserved.instagram.count === 60059, 'instagram preserved');
  assert(preserved.tiktok.count === 31848, 'tiktok preserved');
  assert(preserved.youtube.subscribers === 3420, 'youtube subs preserved');
  assert(preserved.youtube.views === 1904306, 'youtube views preserved');
  assert(preserved.episodes.count === 84, 'episodes preserved');
  assert(preserved.instagram.display === '60K', 'instagram display stays 60K');
  assert(totalAudience(preserved) === 200875, `total ${totalAudience(preserved)}`);
  assert(!numbersChanged(current, preserved), 'unchanged numbers should not commit');

  const failedZero = mergeSocials(current, {
    facebook: { value: 0, exact: true },
    tiktok: { value: 0, exact: true },
    youtube: { subscribers: 0, views: 0 },
  });
  assert(failedZero.facebook.count === 105548, 'zero facebook rejected');
  assert(failedZero.tiktok.count === 31848, 'zero tiktok rejected');
  assert(failedZero.youtube.subscribers === 3420, 'zero youtube rejected');

  const episodes = maxEpisodeNumber(
    [{ number: '084', title: 'EP084' }],
    '<title>NBST EP085 - Next</title>',
  );
  assert(episodes === 85, `episode max ${episodes}`);

  console.log('Self-test passed.');
}

async function main() {
  const current = await readJson(DATA_PATH);
  if (!current?.facebook || !current?.instagram || !current?.tiktok || !current?.youtube) {
    throw new Error('data/socials.json is missing required platform counts.');
  }

  console.log('Instagram stays manual in data/socials.json.');

  const [youtube, tiktok, facebook, episodes] = await Promise.all([
    refreshYouTube(),
    refreshTikTok(),
    refreshFacebook(),
    refreshEpisodes(),
  ]);

  const next = mergeSocials(current, { youtube, tiktok, facebook, episodes });
  const total = totalAudience(next);
  console.log(
    `Totals: Facebook ${next.facebook.count}, Instagram ${next.instagram.count}, TikTok ${next.tiktok.count}, YouTube ${next.youtube.subscribers} / ${next.youtube.views} views, episodes ${next.episodes.count}+, audience ${total}.`,
  );

  if (!numbersChanged(current, next)) {
    console.log('socials.json already up to date.');
    return;
  }

  next.updatedAt = new Date().toISOString();
  const nextText = `${JSON.stringify(next, null, 2)}\n`;

  if (dryRun) {
    console.log('Dry run: socials.json would change. Not writing.');
    console.log(nextText);
    return;
  }

  await writeFile(DATA_PATH, nextText);
  console.log('Wrote data/socials.json');
}

const isDirectRun =
  Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (selfTest) {
  runSelfTest();
} else if (isDirectRun) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
