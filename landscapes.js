'use strict';

const defaultStarters = [
  { id: 'morning', name: '朝霧の湖', color: '#5d6e46' },
  { id: 'coast', name: '潮風の岬', color: '#315d60' },
  { id: 'forest', name: '白花の森', color: '#344f32' },
];
const defaultRewards = [
  { id: 'bloom', name: '春霞の谷', color: '#725960' },
  { id: 'autumn', name: '秋色の入り江', color: '#845336' },
  { id: 'snow', name: '雪明かりの峠', color: '#4a6274' },
  { id: 'stars', name: '星を映す湖', color: '#2a405c' },
  { id: 'aurora', name: 'オーロラの夜', color: '#224d54' },
];

const customizationFilename = 'landscape-customizations.js';
const customizationDeclaration = 'const customLandscapes = ';

function landscapeImage(art) {
  return art.image ?? `assets/${art.id}.jpg`;
}

function validImage(image) {
  return typeof image === 'string' && /^data:image\/(jpeg|png|webp);base64,[a-z\d+/]+={0,2}$/i.test(image);
}

function landscapeName(value) {
  return typeof value === 'string' ? value.trim().slice(0, 48) : '';
}

function imageOverrides(source, images) {
  const overrides = {};
  for (const { id } of images) {
    const entry = source?.[id];
    const name = landscapeName(entry?.name);
    const image = validImage(entry?.image) ? entry.image : '';
    if (name || image) overrides[id] = { ...(name && { name }), ...(image && { image }) };
  }
  return overrides;
}

function readLandscapeSettings(source) {
  const compatible = source?.version === 1 ? source : undefined;
  const replacements = imageOverrides(compatible?.replacements, [...defaultStarters, ...defaultRewards]);
  const additions = [];
  const ids = new Set();
  for (const entry of Array.isArray(compatible?.additions) ? compatible.additions : []) {
    if (typeof entry?.id !== 'string' || !/^extra-[a-f0-9]{16}$/.test(entry.id)
      || ids.has(entry.id) || !validImage(entry.image)) continue;
    ids.add(entry.id);
    additions.push({ id: entry.id, name: landscapeName(entry.name) || '追加の風景', image: entry.image });
  }
  const series = {};
  for (const { id } of [...defaultStarters, ...additions]) {
    const rewards = imageOverrides(compatible?.series?.[id], defaultRewards);
    if (Object.keys(rewards).length) series[id] = rewards;
  }
  return { version: 1, replacements, additions, series };
}

function starterImages(settings) {
  return [
    ...defaultStarters.map(art => ({ ...art, ...settings.replacements[art.id] })),
    ...settings.additions.map(art => ({ color: '#365147', ...art })),
  ];
}

function seriesRewards(settings, starterId) {
  const overrides = settings.series[starterId];
  return defaultRewards.map(art => ({ ...art, ...settings.replacements[art.id], ...overrides?.[art.id] }));
}

function publishedLandscapeSettings() {
  return readLandscapeSettings(typeof customLandscapes === 'undefined' ? undefined : customLandscapes);
}

function accessBrowserLandscapeSettings(mode, update) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('field-notes-landscapes', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('settings');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      let transaction;
      let request;
      try {
        transaction = database.transaction('settings', mode);
        request = update(transaction.objectStore('settings'));
      } catch (error) {
        database.close();
        reject(error);
        return;
      }
      transaction.oncomplete = () => {
        database.close();
        resolve(request.result);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    };
  });
}

async function activeLandscapeSettings() {
  try {
    const saved = await accessBrowserLandscapeSettings('readonly', store => store.get('artwork'));
    if (saved?.version === 1) return readLandscapeSettings(saved);
  } catch {
    // The published images still work when browser storage is disabled.
  }
  return publishedLandscapeSettings();
}

function saveBrowserLandscapeSettings(settings) {
  const snapshot = structuredClone(readLandscapeSettings(settings));
  const matchesPublished = JSON.stringify(snapshot) === JSON.stringify(publishedLandscapeSettings());
  return accessBrowserLandscapeSettings('readwrite', store =>
    matchesPublished ? store.delete('artwork') : store.put(snapshot, 'artwork'));
}
