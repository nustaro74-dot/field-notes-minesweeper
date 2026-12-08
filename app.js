'use strict';

const stages = [
  { name: '森の入口', difficulty: '入門', width: 8, height: 8, mines: 10 },
  { name: '花の谷', difficulty: '初級', width: 10, height: 10, mines: 18 },
  { name: '紅葉の湖畔', difficulty: '中級', width: 12, height: 12, mines: 30 },
  { name: '雪の峠', difficulty: '上級', width: 14, height: 14, mines: 46 },
  { name: '星降る尾根', difficulty: '達人', width: 16, height: 16, mines: 66 },
];
let starters;
let rewards;
let landscapes;
let gameSettings;
const saveKey = 'field-notes-progress-v1';
const byId = id => document.getElementById(id);
const labelNumber = value => String(value).padStart(2, '0');
const artUrl = id => `url("${landscapeImage(landscapes.find(art => art.id === id))}")`;

function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(saveKey));
    const cleared = Number.isInteger(saved?.cleared) && saved.cleared >= 0
      ? Math.min(saved.cleared, stages.length) : 0;
    const starter = starters.find(art => art.id === saved?.starter)
      ?? starters.find(art => art.id === saved?.landscape) ?? starters[0];
    const unlocked = [...starters, ...defaultRewards.slice(0, cleared)];
    const landscape = unlocked.find(art => art.id === saved?.landscape)?.id ?? starter.id;
    return { cleared, landscape, starter: starter.id };
  } catch {
    return { cleared: 0, landscape: starters[0].id, starter: starters[0].id };
  }
}

let progress;
const board = byId('board');
const stageList = byId('stage-list');
const gallery = byId('gallery-list');
let stageIndex;
let field;
let cellButtons;
let focusedIndex;
let flagMode;
let startedAt;
let elapsed;
let clock;

function saveProgress() {
  try {
    localStorage.setItem(saveKey, JSON.stringify(progress));
  } catch {
    // Progress is still available for this session if browser storage is unavailable.
  }
}

function renderLandscape() {
  const art = landscapes.find(item => item.id === progress.landscape);
  const hero = byId('hero-art');
  hero.style.backgroundImage = artUrl(art.id);
  hero.style.backgroundColor = art.color;
  board.style.setProperty('--board-art', artUrl(art.id));
  byId('hero-location').textContent = art.name;
}

function stageLandscape(index) {
  return index === 0 ? progress.starter : rewards[index - 1].id;
}

function loadSeriesRewards() {
  rewards = seriesRewards(gameSettings, progress.starter);
  landscapes = [...starters, ...rewards];
}

function selectLandscape(id) {
  const changesSeries = progress.starter !== id && starters.some(art => art.id === id);
  progress.landscape = id;
  if (changesSeries) {
    progress.starter = id;
    loadSeriesRewards();
    board.style.setProperty('--reward-art', artUrl(rewards[stageIndex].id));
    renderSidebar();
    renderResultAction();
    gallery.querySelector(`[data-landscape="${id}"]`)?.focus({ preventScroll: true });
  }
  saveProgress();
  renderLandscape();
  for (const choice of gallery.querySelectorAll('.landscape')) choice.setAttribute('aria-pressed', choice.dataset.landscape === id);
}

function renderSidebar() {
  const stageRows = stages.map((stage, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const cleared = index < progress.cleared;
    button.type = 'button';
    button.className = 'stage-button';
    button.disabled = index > progress.cleared;
    if (!button.disabled) button.style.setProperty('--stage-art', artUrl(stageLandscape(index)));
    if (index === stageIndex) button.setAttribute('aria-current', 'step');
    button.innerHTML = `<span class="stage-number">${labelNumber(index + 1)}</span>
      <span class="stage-description"><strong>${stage.name}</strong><small>${stage.width} × ${stage.height} · ${stage.mines} 地雷</small></span>
      <span class="stage-indicator">${cleared ? 'クリア済み' : button.disabled ? '未解放' : 'プレイ可'}</span>`;
    button.addEventListener('click', () => {
      if (stageIndex === index) {
        selectLandscape(stageLandscape(index));
        return;
      }
      if (field.phase === 'playing' && !window.confirm('このプレイを終了して、別のステージに移動しますか？')) return;
      selectLandscape(stageLandscape(index));
      startStage(index);
      byId('game').scrollIntoView({ block: 'start' });
      focusCell(0);
    });
    item.append(button);
    return item;
  });
  stageList.replaceChildren(...stageRows);
  byId('progress-label').textContent = `${progress.cleared} / ${stages.length} クリア`;
  const bar = byId('progress-bar');
  bar.style.width = `${progress.cleared / stages.length * 100}%`;
  bar.parentElement.setAttribute('aria-valuenow', progress.cleared);

  const count = starters.length + progress.cleared;
  byId('gallery-count').textContent = `${count} / ${landscapes.length}`;
  byId('gallery-rewards-title').textContent = `↓ 「${starters.find(art => art.id === progress.starter).name}」の報酬`;
  const choices = landscapes.map((art, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'landscape';
    button.disabled = index >= count;
    button.dataset.landscape = art.id;
    button.setAttribute('aria-label', button.disabled ? `ステージ ${index - starters.length + 1} クリアで解放` : art.name);
    button.setAttribute('aria-pressed', art.id === progress.landscape);
    const thumbnail = document.createElement('span');
    thumbnail.className = 'thumbnail';
    if (!button.disabled) {
      thumbnail.style.backgroundImage = artUrl(art.id);
      thumbnail.style.backgroundColor = art.color;
    } else {
      thumbnail.textContent = '♙';
      thumbnail.setAttribute('aria-hidden', 'true');
    }
    const name = document.createElement('span');
    name.textContent = button.disabled ? `STAGE ${labelNumber(index - starters.length + 1)}` : art.name;
    button.append(thumbnail, name);
    if (index >= starters.length && !button.disabled) {
      const step = document.createElement('small');
      step.className = 'gallery-step';
      step.textContent = `STAGE ${labelNumber(index - starters.length + 1)}`;
      button.append(step);
    }
    button.addEventListener('click', () => {
      selectLandscape(art.id);
      byId('announcement').textContent = `背景を「${art.name}」に変更しました。`;
    });
    return button;
  });
  byId('gallery-starters').replaceChildren(...choices.slice(0, starters.length));
  byId('gallery-rewards').replaceChildren(...choices.slice(starters.length));
}

function updateTimer() {
  if (startedAt !== null) elapsed = Math.floor((performance.now() - startedAt) / 1000);
  byId('timer').textContent = `${labelNumber(Math.floor(elapsed / 60))}:${labelNumber(elapsed % 60)}`;
}

function setFlagMode(enabled) {
  flagMode = enabled;
  byId('reveal-mode').setAttribute('aria-pressed', !enabled);
  byId('flag-mode').setAttribute('aria-pressed', enabled);
}

function startStage(index) {
  stageIndex = index;
  const { width, height, mines, name, difficulty } = stages[index];
  field = new Minefield(width, height, mines);
  clearInterval(clock);
  startedAt = null;
  elapsed = 0;
  focusedIndex = 0;
  updateTimer();
  setFlagMode(false);
  byId('stage-kicker').textContent = `STAGE ${labelNumber(index + 1)} / ${labelNumber(stages.length)}`;
  byId('stage-title').textContent = name;
  byId('difficulty').textContent = difficulty;
  byId('board-size').textContent = `${width} × ${height}`;
  byId('result').hidden = true;
  board.style.setProperty('--columns', width);
  board.style.setProperty('--rows', height);
  board.style.setProperty('--reward-art', artUrl(rewards[index].id));
  cellButtons = field.cells.map((_, cellIndex) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cell';
    button.dataset.index = cellIndex;
    button.style.setProperty('--column', cellIndex % width);
    button.style.setProperty('--row', Math.floor(cellIndex / width));
    button.tabIndex = cellIndex === 0 ? 0 : -1;
    return button;
  });
  board.replaceChildren(...cellButtons);
  byId('board-scroll').scrollLeft = 0;
  renderBoard();
  renderSidebar();
}

function renderBoard() {
  board.dataset.phase = field.phase;
  byId('mine-count').textContent = field.phase === 'won' ? 0 : field.mines - field.flags;
  const lost = field.phase === 'lost';
  const won = field.phase === 'won';
  field.cells.forEach((cell, index) => {
    const button = cellButtons[index];
    const position = `${Math.floor(index / field.width) + 1} 行 ${index % field.width + 1} 列`;
    let state = 'closed';
    let content = '';
    let label = '未開封';
    if (lost && cell.mine && (!cell.flag || field.exploded === index)) {
      state = field.exploded === index ? 'exploded' : 'mine';
      content = '✹';
      label = '地雷';
    } else if (lost && cell.flag && !cell.mine) {
      state = 'wrong';
      content = '×';
      label = '旗の位置に地雷なし';
    } else if (cell.flag || (won && cell.mine)) {
      state = 'flag';
      content = '⚑';
      label = '旗あり';
    } else if (cell.open) {
      state = `open n${cell.count}`;
      content = cell.count || '';
      label = cell.count ? `周囲に地雷 ${cell.count} 個` : '周囲に地雷なし';
    }
    button.className = `cell ${state}`;
    button.textContent = content;
    button.setAttribute('aria-label', `${position}、${label}`);
  });
}

function renderResultAction() {
  const showNextStage = field.phase === 'won' && stageIndex < stages.length - 1;
  const nextStageArt = byId('next-stage-art');
  nextStageArt.hidden = !showNextStage;
  if (showNextStage) nextStageArt.style.backgroundImage = artUrl(stageLandscape(stageIndex + 1));
  byId('result-action-label').textContent = showNextStage ? '次のステージへ' : 'もう一度遊ぶ';
}

function finishRound() {
  clearInterval(clock);
  updateTimer();
  startedAt = null;
  const won = field.phase === 'won';
  const newClear = won && stageIndex === progress.cleared;
  const finalStage = stageIndex === stages.length - 1;
  const result = byId('result');
  if (newClear) {
    progress.cleared++;
    saveProgress();
    renderSidebar();
  }
  const title = won ? (finalStage ? '全ステージクリア！' : 'ステージクリア！') : '地雷を開いてしまいました';
  const detail = newClear ? `新しい背景「${rewards[stageIndex].name}」を解放しました。`
    : won ? `クリアタイム ${byId('timer').textContent}` : '同じステージにもう一度挑戦できます。';
  byId('result-title').textContent = title;
  byId('result-detail').textContent = detail;
  renderResultAction();
  byId('announcement').textContent = `${title} ${detail}`;
  result.dataset.outcome = field.phase;
  result.hidden = false;
  byId('result-action').focus();
}

function playCell(index, placeFlag) {
  if (field.phase === 'lost' || field.phase === 'won') return;
  if (placeFlag) {
    field.flag(index);
  } else {
    const wasReady = field.phase === 'ready';
    field.reveal(index);
    if (wasReady && field.phase !== 'ready') {
      startedAt = performance.now();
      clock = setInterval(updateTimer, 250);
    }
  }
  renderBoard();
  if (field.phase === 'won' || field.phase === 'lost') finishRound();
}

function focusCell(index) {
  cellButtons[index].focus();
}

board.addEventListener('focusin', event => {
  const target = event.target.closest('.cell');
  if (!target) return;
  cellButtons[focusedIndex].tabIndex = -1;
  focusedIndex = Number(target.dataset.index);
  target.tabIndex = 0;
});
board.addEventListener('click', event => {
  const target = event.target.closest('.cell');
  if (target) playCell(Number(target.dataset.index), flagMode);
});
board.addEventListener('contextmenu', event => {
  const target = event.target.closest('.cell');
  if (!target) return;
  event.preventDefault();
  playCell(Number(target.dataset.index), true);
});
board.addEventListener('keydown', event => {
  const target = event.target.closest('.cell');
  if (!target) return;
  const index = Number(target.dataset.index);
  const column = index % field.width;
  if (event.key.toLowerCase() === 'f') {
    event.preventDefault();
    if (!event.repeat) playCell(index, true);
    return;
  }
  const offsets = { ArrowLeft: column > 0 ? -1 : 0, ArrowRight: column + 1 < field.width ? 1 : 0,
    ArrowUp: -field.width, ArrowDown: field.width };
  if (!Object.hasOwn(offsets, event.key)) return;
  event.preventDefault();
  const next = index + offsets[event.key];
  if (cellButtons[next]) focusCell(next);
});
byId('reveal-mode').addEventListener('click', () => setFlagMode(false));
byId('flag-mode').addEventListener('click', () => setFlagMode(true));
byId('restart').addEventListener('click', () => startStage(stageIndex));
byId('result-action').addEventListener('click', () => {
  const next = field.phase === 'won' && stageIndex + 1 < stages.length ? stageIndex + 1 : stageIndex;
  if (next !== stageIndex) selectLandscape(stageLandscape(next));
  startStage(next);
  focusCell(0);
});

activeLandscapeSettings().then(settings => {
  gameSettings = settings;
  starters = starterImages(settings);
  progress = loadProgress();
  loadSeriesRewards();
  renderLandscape();
  startStage(Math.min(progress.cleared, stages.length - 1));
  byId('workspace').inert = false;
});
