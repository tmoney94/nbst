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

loadEpisodes();
