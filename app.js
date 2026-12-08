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
const legacyProgressKey = 'field-notes-progress-v1';
const activeSeriesKey = 'field-notes-active-series-v2';
const seriesProgressKey = id => `field-notes-series-progress-v2:${id}`;
const seriesRoundKey = id => `field-notes-series-round-v1:${id}`;
const seriesProgress = new Map();
const sessionRounds = new Map();
const byId = id => document.getElementById(id);
const labelNumber = value => String(value).padStart(2, '0');
const artUrl = id => `url("${landscapeImage(landscapes.find(art => art.id === id))}")`;

function readProgressValue(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function normalizeProgress(saved, id) {
  const cleared = Number.isInteger(saved?.cleared) && saved.cleared >= 0
    ? Math.min(saved.cleared, stages.length) : 0;
  const unlocked = defaultRewards.slice(0, cleared);
  const landscape = unlocked.find(art => art.id === saved?.landscape)?.id ?? id;
  return { cleared, landscape };
}

function progressForSeries(id) {
  const saved = readProgressValue(seriesProgressKey(id));
  const cached = seriesProgress.get(id);
  if (!saved && cached) return cached;
  const record = normalizeProgress(saved, id);
  if (cached && cached.cleared > record.cleared) return cached;
  seriesProgress.set(id, record);
  return record;
}

function loadProgress() {
  const savedSeries = readProgressValue(activeSeriesKey);
  const legacy = savedSeries === null ? readProgressValue(legacyProgressKey) : null;
  const selected = starters.find(art => art.id === (savedSeries ?? legacy?.starter))
    ?? starters.find(art => art.id === legacy?.landscape) ?? starters[0];
  activeSeries = selected.id;
  if (legacy && !readProgressValue(seriesProgressKey(activeSeries))) {
    seriesProgress.set(activeSeries, normalizeProgress(legacy, activeSeries));
  }
  progress = progressForSeries(activeSeries);
  saveProgress();
}

let activeSeries;
let progress;
const board = byId('board');
const stageList = byId('stage-list');
const gallery = byId('gallery-list');
let stageIndex;
let field;
let cellButtons;
let focusedIndex;
let flagMode;
let startedAt = null;
let elapsed = 0;
let clock;
let savedRoundText = null;

function saveProgress() {
  const key = seriesProgressKey(activeSeries);
  const stored = normalizeProgress(readProgressValue(key), activeSeries);
  progress.cleared = Math.max(progress.cleared, stored.cleared);
  try {
    localStorage.setItem(key, JSON.stringify(progress));
    localStorage.setItem(activeSeriesKey, JSON.stringify(activeSeries));
  } catch {
    // Progress is still available for this session if browser storage is unavailable.
  }
}

function readRound(id) {
  if (sessionRounds.has(id)) return sessionRounds.get(id);
  try {
    return localStorage.getItem(seriesRoundKey(id));
  } catch {
    return null;
  }
}

function saveRound() {
  const cells = field.snapshot();
  const text = cells ? JSON.stringify({ stage: stageIndex, cells, elapsed: elapsedTime(), flagMode }) : null;
  try {
    const key = seriesRoundKey(activeSeries);
    if (text === null) localStorage.removeItem(key);
    else localStorage.setItem(key, text);
    sessionRounds.delete(activeSeries);
  } catch {
    sessionRounds.set(activeSeries, text);
  }
  savedRoundText = text;
  const choice = gallery.querySelector(`[data-landscape="${activeSeries}"]`);
  if (choice) updateResumeBadge(choice, cells ? stageIndex : null, progress.cleared);
}

function readRoundSnapshot(text, cleared) {
  try {
    const round = JSON.parse(text);
    const stage = Number.isInteger(round?.stage) && round.stage <= cleared ? stages[round.stage] : null;
    if (!stage) return null;
    const restored = Minefield.restore(stage.width, stage.height, stage.mines, round.cells);
    return restored ? { ...round, field: restored } : null;
  } catch {
    return null;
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
  return index === 0 ? activeSeries : rewards[index - 1].id;
}

function loadSeriesRewards() {
  rewards = seriesRewards(gameSettings, activeSeries);
  landscapes = [...starters, ...rewards];
}

function selectLandscape(id) {
  progress.landscape = id;
  saveProgress();
  renderLandscape();
  for (const choice of gallery.querySelectorAll('.landscape')) choice.setAttribute('aria-pressed', choice.dataset.landscape === id);
}

function nextStageToPlay() {
  return Math.min(progress.cleared, stages.length - 1);
}

function resumeSeries() {
  savedRoundText = readRound(activeSeries);
  const round = readRoundSnapshot(savedRoundText, progress.cleared);
  startStage(round?.stage ?? nextStageToPlay(), round);
  return Boolean(round);
}

function switchSeries(art) {
  suspendRound();
  activeSeries = art.id;
  progress = progressForSeries(activeSeries);
  loadSeriesRewards();
  saveProgress();
  renderLandscape();
  const resumed = resumeSeries();
  byId('announcement').textContent = `「${art.name}」のステージ ${stageIndex + 1} を${resumed ? '再開' : '開始'}しました。`;
  byId('game').scrollIntoView({ block: 'start' });
  focusCell(0);
}

function updateResumeBadge(button, stage, cleared) {
  const badge = button.querySelector('.gallery-resume');
  const hasRound = Number.isInteger(stage);
  const text = hasRound ? `続きから再開\nステージ ${stage + 1}` : '';
  if (badge.textContent === text && badge.hidden === !hasRound) return;
  badge.textContent = text;
  badge.hidden = !hasRound;
  const clearCount = `${cleared} / ${stages.length} クリア`;
  button.setAttribute('aria-description', hasRound ? `${clearCount}。ステージ ${stage + 1} の続きから再開` : clearCount);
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
      if (field.snapshot() && !window.confirm('途中の盤面を破棄して、このシリーズの別のステージに移動しますか？')) return;
      selectLandscape(stageLandscape(index));
      startStage(index);
      saveRound();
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
  byId('gallery-rewards-title').textContent = `↓ 「${starters.find(art => art.id === activeSeries).name}」の報酬`;
  const choices = landscapes.map((art, index) => {
    const isStarter = index < starters.length;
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
    if (isStarter || !button.disabled) {
      const step = document.createElement('small');
      step.className = 'gallery-step';
      if (isStarter) {
        const { cleared } = art.id === activeSeries ? progress : progressForSeries(art.id);
        step.textContent = `${cleared} / ${stages.length} クリア`;
        button.setAttribute('aria-description', step.textContent);
        if (art.id === activeSeries) button.setAttribute('aria-current', 'true');
        const badge = document.createElement('span');
        badge.className = 'gallery-resume';
        badge.hidden = true;
        button.append(step, badge);
        const round = readRoundSnapshot(readRound(art.id), cleared);
        updateResumeBadge(button, round?.stage, cleared);
      } else {
        step.textContent = `STAGE ${labelNumber(index - starters.length + 1)}`;
        button.append(step);
      }
    }
    button.addEventListener('click', () => {
      if (isStarter && (art.id !== activeSeries || (!field.snapshot() && stageIndex !== nextStageToPlay()))) {
        switchSeries(art);
        return;
      }
      selectLandscape(art.id);
      byId('announcement').textContent = `背景を「${art.name}」に変更しました。`;
    });
    return button;
  });
  byId('gallery-starters').replaceChildren(...choices.slice(0, starters.length));
  byId('gallery-rewards').replaceChildren(...choices.slice(starters.length));
}

function elapsedTime() {
  return startedAt === null ? elapsed : elapsed + performance.now() - startedAt;
}

function updateTimer() {
  const seconds = Math.floor(elapsedTime() / 1000);
  byId('timer').textContent = `${labelNumber(Math.floor(seconds / 60))}:${labelNumber(seconds % 60)}`;
}

function startTimer() {
  if (field?.phase !== 'playing' || startedAt !== null || document.hidden) return;
  startedAt = performance.now();
  clock = setInterval(updateTimer, 250);
}

function stopTimer() {
  elapsed = elapsedTime();
  startedAt = null;
  clearInterval(clock);
  updateTimer();
}

function suspendRound() {
  if (!field) return;
  stopTimer();
  // Only refresh the timer if another tab has not replaced this saved board.
  if (field.snapshot() && readRound(activeSeries) === savedRoundText) saveRound();
}

function setFlagMode(enabled) {
  flagMode = enabled;
  byId('reveal-mode').setAttribute('aria-pressed', !enabled);
  byId('flag-mode').setAttribute('aria-pressed', enabled);
}

function startStage(index, round = null) {
  stageIndex = index;
  const { width, height, mines, name, difficulty } = stages[index];
  field = round?.field ?? new Minefield(width, height, mines);
  clearInterval(clock);
  startedAt = null;
  elapsed = Number.isFinite(round?.elapsed) && round.elapsed >= 0 ? round.elapsed : 0;
  focusedIndex = 0;
  updateTimer();
  setFlagMode(round?.flagMode === true);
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
  startTimer();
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
  stopTimer();
  const won = field.phase === 'won';
  const newClear = won && stageIndex === progress.cleared;
  const finalStage = stageIndex === stages.length - 1;
  const result = byId('result');
  if (newClear) {
    progress.cleared++;
    saveProgress();
    renderSidebar();
  }
  saveRound();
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
    field.reveal(index);
    startTimer();
  }
  renderBoard();
  if (field.phase === 'won' || field.phase === 'lost') finishRound();
  else saveRound();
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
for (const [id, enabled] of [['reveal-mode', false], ['flag-mode', true]]) {
  byId(id).addEventListener('click', () => {
    setFlagMode(enabled);
    if (field.snapshot()) saveRound();
  });
}
byId('restart').addEventListener('click', () => {
  startStage(stageIndex);
  saveRound();
});
byId('result-action').addEventListener('click', () => {
  const next = field.phase === 'won' && stageIndex + 1 < stages.length ? stageIndex + 1 : stageIndex;
  if (next !== stageIndex) selectLandscape(stageLandscape(next));
  startStage(next);
  focusCell(0);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspendRound();
  else startTimer();
});
window.addEventListener('pagehide', suspendRound);
window.addEventListener('pageshow', startTimer);

activeLandscapeSettings().then(settings => {
  gameSettings = settings;
  starters = starterImages(settings);
  loadProgress();
  loadSeriesRewards();
  renderLandscape();
  resumeSeries();
  byId('workspace').inert = false;
});
