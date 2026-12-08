'use strict';

const template = document.getElementById('image-card');
const statusLine = document.getElementById('editor-status');
const saveButton = document.getElementById('save-browser-settings');
const defaultImages = new Map([...defaultStarters, ...defaultRewards].map(art => [art.id, art]));
const maxSettingsBytes = 20 * 1024 * 1024;
let settings;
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
  try {
    showStatus('ファイルを読み込んでいます…');
    await apply(files);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    busy = false;
    saveButton.disabled = false;
  }
}

function updateImage(id, changes) {
  const original = defaultImages.get(id);
  if (original) {
    settings.replacements[id] = { ...settings.replacements[id], ...changes };
    const entry = settings.replacements[id];
    if (entry.name === original.name) delete entry.name;
    if (!entry.name && !entry.image) delete settings.replacements[id];
  } else {
    Object.assign(settings.additions.find(art => art.id === id), changes);
  }
  markChanged();
}

function imageCard(art, slot) {
  const card = template.content.firstElementChild.cloneNode(true);
  const original = defaultImages.get(art.id);
  const picture = card.querySelector('img');
  const name = card.querySelector('.image-name');
  const file = card.querySelector('input[type="file"]');
  const discard = card.querySelector('.discard-image');
  picture.src = landscapeImage(art);
  card.querySelector('.image-slot').textContent = slot;
  name.value = art.name;
  file.setAttribute('aria-label', `${slot}「${art.name}」の画像を差し替え`);
  discard.textContent = original ? '元に戻す' : '追加を取り消す';
  discard.hidden = original && !settings.replacements[art.id];
  const displayName = () => landscapeName(name.value) || original?.name || '追加の風景';
  name.addEventListener('input', () => {
    const value = displayName();
    updateImage(art.id, { name: value });
    file.setAttribute('aria-label', `${slot}「${value}」の画像を差し替え`);
    discard.hidden = original && !settings.replacements[art.id];
    showStatus('表示名を変更しました。');
  });
  name.addEventListener('blur', () => { name.value = displayName(); });
  file.addEventListener('change', event => readFiles(event, async ([selected]) => {
    const image = await prepareImage(selected);
    updateImage(art.id, { image });
    picture.src = image;
    discard.hidden = false;
    showStatus(`「${name.value}」の画像を差し替えました。`);
  }));
  discard.addEventListener('click', () => {
    if (busy) return;
    if (original) {
      delete settings.replacements[art.id];
      picture.src = landscapeImage(original);
      name.value = original.name;
      file.setAttribute('aria-label', `${slot}「${original.name}」の画像を差し替え`);
      discard.hidden = true;
      file.focus();
    } else {
      settings.additions = settings.additions.filter(item => item.id !== art.id);
      card.remove();
      document.getElementById('add-images').focus();
    }
    markChanged();
    showStatus(original ? '元の画像と表示名に戻しました。' : '追加した画像を一覧から外しました。');
  });
  return card;
}

function renderImages() {
  const { starters, rewards } = landscapeCollections(settings);
  document.getElementById('starter-images').replaceChildren(...starters.map((art, index) =>
    imageCard(art, index < defaultStarters.length ? `初期背景 ${index + 1}` : '追加した背景')));
  document.getElementById('reward-images').replaceChildren(...rewards.map((art, index) => {
    const step = document.createElement('li');
    step.append(imageCard(art, `ステージ ${index + 1} の報酬`));
    return step;
  }));
}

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
  markChanged();
  const list = document.getElementById('starter-images');
  list.append(...additions.map(art => imageCard(art, '追加した背景')));
  showStatus(`${additions.length}枚の背景を追加しました。`);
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
  const contents = `${customizationDeclaration}${JSON.stringify(settings, null, 2)};\n`;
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
