'use strict';

const template = document.getElementById('image-card');
const statusLine = document.getElementById('editor-status');
const saveButton = document.getElementById('save-browser-settings');
const seriesPicker = document.getElementById('series-picker');
const maxSettingsBytes = 20 * 1024 * 1024;
let settings;
let selectedSeries;
let busy = false;
let changed = false;
let revision = 0;

function showStatus(message, isError = false) {
  statusLine.textContent = message;
  statusLine.dataset.error = isError;
}

function markChanged() {
  changed = true;
  revision++;
}

function createImageId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `extra-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

async function prepareImage(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error(`「${file.name}」は25 MB以下の画像を選んでください。`);
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error(`「${file.name}」を開けません。JPEG・PNG・WebPの画像を選んでください。`);
  }

  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1440 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    image.close();
  }
}

async function readFiles(event, apply) {
  const input = event.currentTarget;
  const files = Array.from(input.files);
  input.value = '';
  if (!files.length || busy) return;
  busy = true;
  saveButton.disabled = true;
  seriesPicker.disabled = true;
  try {
    showStatus('ファイルを読み込んでいます…');
    await apply(files);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    busy = false;
    saveButton.disabled = false;
    seriesPicker.disabled = false;
  }
}

function updateImage(id, original, changes, rewardSeries) {
  if (original) {
    const overrides = rewardSeries ? (settings.series[rewardSeries] ??= {}) : settings.replacements;
    const entry = overrides[id] = { ...overrides[id], ...changes };
    if (entry.name === original.name) delete entry.name;
    if (!entry.name && !entry.image) delete overrides[id];
  } else {
    Object.assign(settings.additions.find(art => art.id === id), changes);
  }
  markChanged();
}

function imageCard(art, slot, original, rewardSeries) {
  const card = template.content.firstElementChild.cloneNode(true);
  const picture = card.querySelector('img');
  const name = card.querySelector('.image-name');
  const file = card.querySelector('input[type="file"]');
  const discard = card.querySelector('.discard-image');
  const overrides = () => rewardSeries ? settings.series[rewardSeries] : settings.replacements;
  const refreshDiscard = () => { discard.hidden = Boolean(original && !overrides()?.[art.id]); };
  picture.src = landscapeImage(art);
  card.querySelector('.image-slot').textContent = slot;
  name.value = art.name;
  file.setAttribute('aria-label', `${slot}「${art.name}」の画像を差し替え`);
  discard.textContent = original ? '元に戻す' : '追加したシリーズを外す';
  refreshDiscard();
  const displayName = () => landscapeName(name.value) || original?.name || '追加の風景';
  name.addEventListener('input', () => {
    const value = displayName();
    updateImage(art.id, original, { name: value }, rewardSeries);
    if (!rewardSeries) seriesPicker.selectedOptions[0].textContent = value;
    file.setAttribute('aria-label', `${slot}「${value}」の画像を差し替え`);
    refreshDiscard();
    showStatus('表示名を変更しました。');
  });
  name.addEventListener('blur', () => { name.value = displayName(); });
  file.addEventListener('change', event => readFiles(event, async ([selected]) => {
    const image = await prepareImage(selected);
    updateImage(art.id, original, { image }, rewardSeries);
    picture.src = image;
    discard.hidden = false;
    showStatus(`「${name.value}」の画像を差し替えました。`);
  }));
  discard.addEventListener('click', () => {
    if (busy) return;
    if (original) {
      delete overrides()[art.id];
      picture.src = landscapeImage(original);
      name.value = original.name;
      if (!rewardSeries) seriesPicker.selectedOptions[0].textContent = original.name;
      file.setAttribute('aria-label', `${slot}「${original.name}」の画像を差し替え`);
      discard.hidden = true;
      file.focus();
    } else {
      settings.additions = settings.additions.filter(item => item.id !== art.id);
      delete settings.series[art.id];
      renderImages();
      seriesPicker.focus();
    }
    markChanged();
    showStatus(original ? '元の画像と表示名に戻しました。' : '追加したシリーズを一覧から外しました。');
  });
  return card;
}

function renderSeries(starter) {
  const sharedRewards = seriesRewards(settings);
  const rewards = seriesRewards(settings, starter.id);
  const firstImage = imageCard(starter, '最初の画像', defaultStarters.find(art => art.id === starter.id));
  const cards = [firstImage, ...rewards.map((art, index) =>
    imageCard(art, `ステージ ${index + 1} の報酬`, sharedRewards[index], starter.id))];
  document.getElementById('series-images').replaceChildren(...cards.map(card => {
    const step = document.createElement('li');
    step.append(card);
    return step;
  }));
}

function renderImages() {
  const starters = starterImages(settings);
  const active = starters.find(art => art.id === selectedSeries) ?? starters[0];
  selectedSeries = active.id;
  seriesPicker.replaceChildren(...starters.map(art => {
    const option = document.createElement('option');
    option.value = art.id;
    option.textContent = art.name;
    return option;
  }));
  seriesPicker.value = selectedSeries;
  renderSeries(active);
}

seriesPicker.addEventListener('change', () => {
  selectedSeries = seriesPicker.value;
  renderSeries(starterImages(settings).find(art => art.id === selectedSeries));
});

saveButton.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  saveButton.disabled = true;
  const savingRevision = revision;
  try {
    await saveBrowserLandscapeSettings(settings);
    changed = savingRevision !== revision;
    showStatus(changed ? '保存後に編集した変更があります。もう一度保存してください。'
      : 'このブラウザーに保存しました。ゲームに戻ると反映されます。');
  } catch {
    showStatus('ブラウザーに保存できませんでした。空き容量やサイトデータの設定を確認するか、設定ファイルをダウンロードしてください。', true);
  } finally {
    busy = false;
    saveButton.disabled = false;
  }
});

document.getElementById('add-images').addEventListener('change', event => readFiles(event, async files => {
  const additions = [];
  for (const file of files) {
    const name = landscapeName(file.name.replace(/\.[^.]+$/, '')) || '追加の風景';
    additions.push({ id: createImageId(), name, image: await prepareImage(file) });
  }
  settings.additions.push(...additions);
  selectedSeries = additions[0].id;
  markChanged();
  renderImages();
  showStatus(`${additions.length}件のシリーズを追加しました。`);
}));

document.getElementById('import-settings').addEventListener('change', event => readFiles(event, async ([file]) => {
  if (file.size > maxSettingsBytes) throw new Error('20 MB以下の設定ファイルを選んでください。');
  const text = (await file.text()).trim();
  let imported;
  if (text.startsWith(customizationDeclaration) && text.endsWith(';')) {
    try {
      imported = JSON.parse(text.slice(customizationDeclaration.length, -1));
    } catch {
      // The message below also covers files with incomplete or invalid JSON.
    }
  }
  if (imported?.version !== 1 || !imported.replacements || !Array.isArray(imported.additions)) {
    throw new Error(`${customizationFilename} を選んでください。`);
  }
  settings = readLandscapeSettings(imported);
  markChanged();
  renderImages();
  showStatus('設定を読み込みました。「このブラウザーに保存」でゲームに反映できます。');
}));

document.getElementById('export-settings').addEventListener('click', () => {
  if (busy) return;
  const contents = `${customizationDeclaration}${JSON.stringify(readLandscapeSettings(settings), null, 2)};\n`;
  const blob = new Blob([contents], { type: 'text/javascript;charset=utf-8' });
  if (blob.size > maxSettingsBytes) {
    showStatus('設定ファイルが20 MBを超えました。追加した画像の枚数を減らしてから保存してください。', true);
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = customizationFilename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  changed = false;
  showStatus('設定ファイルをダウンロードしました。GitHub にアップロードすると公開ゲームに反映できます。');
});

window.addEventListener('beforeunload', event => {
  if (!changed) return;
  event.preventDefault();
  event.returnValue = true;
});

activeLandscapeSettings().then(activeSettings => {
  settings = activeSettings;
  renderImages();
  document.getElementById('image-manager').inert = false;
});
