const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function watchUrl(videoId) {
  if (!VIDEO_ID.test(videoId || '')) return '';
  return `https://www.youtube.com/watch?v=${videoId}`;
}

function thumbUrl(videoId) {
  if (!VIDEO_ID.test(videoId || '')) return '';
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function metaLine(episode) {
  return [episode.date, episode.duration].filter(Boolean).join(' · ');
}

function renderFeature(episode) {
  const href = watchUrl(episode.videoId);
  const link = el('a', 'feature');
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';

  const image = el('img');
  image.src = thumbUrl(episode.videoId);
  image.alt = '';
  image.width = 480;
  image.height = 270;
  link.append(image);

  const body = el('div', 'feature-body');
  if (episode.number) body.append(el('p', 'feature-num', episode.number));
  body.append(el('h3', null, episode.title || 'Episode'));
  const meta = metaLine(episode);
  if (meta) body.append(el('p', 'feature-meta', meta));
  if (episode.desc) body.append(el('p', 'feature-desc', episode.desc));
  body.append(el('span', 'watch-pill', '▶ Watch on YouTube'));
  link.append(body);
  return link;
}

function renderCard(episode) {
  const link = el('a', 'ep-card');
  link.href = watchUrl(episode.videoId);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';

  const image = el('img');
  image.src = thumbUrl(episode.videoId);
  image.alt = '';
  image.width = 480;
  image.height = 270;
  image.loading = 'lazy';
  link.append(image);

  const body = el('div', 'ep-body');
  if (episode.number) body.append(el('p', 'ep-num', episode.number));
  body.append(el('h3', null, episode.title || 'Episode'));
  const meta = metaLine(episode);
  if (meta) body.append(el('p', 'ep-meta', meta));
  body.append(el('span', 'ep-watch', '▶ Watch on YouTube'));
  link.append(body);
  return link;
}

function showStatus(message, linkHref, linkText) {
  const status = document.querySelector('#episode-status');
  status.replaceChildren();
  status.append(message);
  if (linkHref && linkText) {
    status.append(' ');
    const link = el('a', null, linkText);
    link.href = linkHref;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    status.append(link);
  }
}

function positiveInt(value) {
  const number = typeof value === 'string' ? Number(value.replace(/,/g, '')) : Number(value);
  if (!Number.isFinite(number)) return 0;
  const rounded = Math.round(number);
  return rounded > 0 ? rounded : 0;
}

function stripTrailingZeros(value) {
  return String(value).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

function formatFollowers(count) {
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

function formatTotalAudience(count) {
  const n = positiveInt(count);
  if (!n) return '';
  if (n >= 1000) return `${Math.floor(n / 1000)}K+`;
  return `${n}+`;
}

function formatViews(count) {
  const n = positiveInt(count);
  if (!n) return '';
  if (n >= 1_000_000) {
    const millions = Math.floor(n / 100_000) / 10;
    return `${stripTrailingZeros(millions.toFixed(1))}M+`;
  }
  if (n >= 1000) return `${Math.floor(n / 1000)}K+`;
  return `${n}+`;
}

function setStat(name, value) {
  if (!value) return;
  const node = document.querySelector(`[data-stat="${name}"] .stat-num`);
  if (node) node.textContent = value;
}

function applySocials(data) {
  const facebook = positiveInt(data?.facebook?.count);
  const instagram = positiveInt(data?.instagram?.count);
  const tiktok = positiveInt(data?.tiktok?.count);
  const youtubeSubs = positiveInt(data?.youtube?.subscribers);
  const youtubeViews = positiveInt(data?.youtube?.views);
  const episodes = positiveInt(data?.episodes?.count);

  if (facebook && instagram && tiktok && youtubeSubs) {
    setStat('total', formatTotalAudience(facebook + instagram + tiktok + youtubeSubs));
  }
  if (facebook) setStat('facebook', data.facebook.display || formatFollowers(facebook));
  if (instagram) setStat('instagram', data.instagram.display || formatFollowers(instagram));
  if (tiktok) setStat('tiktok', data.tiktok.display || formatFollowers(tiktok));
  if (youtubeSubs) {
    setStat('youtube', data.youtube.subscribersDisplay || formatFollowers(youtubeSubs));
  }
  if (youtubeViews) {
    const note = document.querySelector('[data-stat-note="youtube-views"]');
    const views = data.youtube.viewsDisplay || formatViews(youtubeViews);
    if (note && views) note.textContent = `${views} total views`;
  }
  if (episodes) setStat('episodes', data.episodes.display || `${episodes}+`);
}

async function loadSocials() {
  try {
    const response = await fetch('./data/socials.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    applySocials(data);
  } catch (error) {
    console.error(error);
  }
}

async function loadEpisodes() {
  const feature = document.querySelector('#episode-feature');
  const grid = document.querySelector('#episode-grid');
  try {
    const response = await fetch('./data/episodes.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Episode list was not an array');

    const episodes = data
      .filter((episode) => episode && watchUrl(episode.videoId))
      .slice(0, 6);

    if (episodes.length === 0) {
      showStatus(
        'No episodes yet.',
        'https://www.youtube.com/@nobutseriouslythoughpodcast',
        'Watch on YouTube',
      );
      return;
    }

    feature.append(renderFeature(episodes[0]));
    for (const episode of episodes.slice(1)) {
      grid.append(renderCard(episode));
    }
    document.querySelector('#episode-status').hidden = true;
  } catch (error) {
    console.error(error);
    showStatus(
      'Could not load episodes.',
      'https://www.youtube.com/@nobutseriouslythoughpodcast',
      'Watch on YouTube',
    );
  }
}

loadSocials();
loadEpisodes();
