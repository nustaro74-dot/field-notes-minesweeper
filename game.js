'use strict';

class Minefield {
  constructor(width, height, mines, random = Math.random) {
    this.width = width;
    this.mines = mines;
    this.random = random;
    this.phase = 'ready';
    this.safeRemaining = width * height - mines;
    this.flags = 0;
    this.cells = Array.from({ length: width * height }, () => ({
      mine: false, count: 0, open: false, flag: false,
    }));
  }

  snapshot() {
    if (this.phase !== 'playing' && !(this.phase === 'ready' && this.flags > 0)) return null;
    return this.cells.map(cell => (cell.mine ? 1 : 0) + (cell.open ? 2 : 0) + (cell.flag ? 4 : 0)).join('');
  }

  static restore(width, height, mines, snapshot) {
    if (typeof snapshot !== 'string' || snapshot.length !== width * height || /[^01245]/.test(snapshot)) return null;
    const field = new Minefield(width, height, mines);
    let placed = 0;
    let opened = 0;
    field.cells.forEach((cell, index) => {
      const state = Number(snapshot[index]);
      if (state & 1) {
        field.addMine(index);
        placed++;
      }
      if (state & 2) {
        cell.open = true;
        opened++;
      }
      if (state & 4) field.flag(index);
    });
    if (placed === 0 && opened === 0 && field.flags > 0) return field;
    if (placed !== mines || opened === 0 || opened >= field.safeRemaining) return null;
    field.safeRemaining -= opened;
    field.phase = 'playing';
    return field;
  }

  neighbors(index) {
    const row = Math.floor(index / this.width);
    const column = index % this.width;
    const surrounding = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const next = (row + dy) * this.width + column + dx;
        if ((dx || dy) && column + dx >= 0 && column + dx < this.width && next >= 0 && next < this.cells.length) {
          surrounding.push(next);
        }
      }
    }
    return surrounding;
  }

  placeMines(first) {
    const safe = new Set([first, ...this.neighbors(first)]);
    const candidates = this.cells.map((_, index) => index).filter(index => !safe.has(index));
    for (let i = 0; i < this.mines; i++) {
      const pick = i + Math.floor(this.random() * (candidates.length - i));
      [candidates[i], candidates[pick]] = [candidates[pick], candidates[i]];
      this.addMine(candidates[i]);
    }
    this.phase = 'playing';
  }

  addMine(index) {
    this.cells[index].mine = true;
    for (const neighbor of this.neighbors(index)) this.cells[neighbor].count++;
  }

  flag(index) {
    const cell = this.cells[index];
    if (this.phase === 'won' || this.phase === 'lost' || cell.open) return;
    cell.flag = !cell.flag;
    this.flags += cell.flag ? 1 : -1;
  }

  reveal(index) {
    const cell = this.cells[index];
    if (this.phase === 'won' || this.phase === 'lost' || cell.flag) return;
    if (this.phase === 'ready') this.placeMines(index);

    const neighbors = this.neighbors(index);
    const pending = cell.open
      ? (cell.count > 0 && neighbors.filter(i => this.cells[i].flag).length === cell.count ? neighbors : [])
      : [index];
    while (pending.length) {
      const next = pending.pop();
      const target = this.cells[next];
      if (target.open || target.flag) continue;
      target.open = true;
      if (target.mine) {
        this.phase = 'lost';
        this.exploded = next;
        return;
      }
      this.safeRemaining--;
      if (!target.count) pending.push(...this.neighbors(next));
    }
    if (!this.safeRemaining) this.phase = 'won';
  }
}

if (typeof module !== 'undefined') module.exports = Minefield;
