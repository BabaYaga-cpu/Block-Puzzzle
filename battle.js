/* =====================================================================
   BATTLE — two boards at once, you against the computer or, through
   battle-online.js, against another person.
   ---------------------------------------------------------------------
   Clearing lines throws stones at the other board. Stones wait in a queue
   first, and your own clears cancel them before anything is sent back.
   When no piece fits, the round is lost. First to BATTLE_WINS rounds.

   The player plays on the normal board, so dragging, clears, colours and
   sounds come from index.html (mode === "battle"). This file owns the
   rules, the computer player, and everything drawn only in battles.
   Loaded after index.html's own script.
   ===================================================================== */
"use strict";

const BATTLE_WINS = 2;
const BATTLE_ATTACK = [0, 2, 5, 9, 14];   // stones for 1, 2, 3, 4+ lines at once
const BATTLE_PERFECT = 10;                // extra stones for emptying the board
const BATTLE_MAX_DROP = 8;                // most stones that land after one piece
const BATTLE_ARM_MS = 2500;               // stones wait at least this long, so there is time to block
const BATTLE_FORCE_MS = 10000;            // and land by themselves after this: waiting is no defence
const BATTLE_LEVELS = {
  /* pace: ms per piece. beam: how many plans it keeps in mind. slip: chance of a careless move */
  easy:   { name: "Easy",   pace: 5000, beam: 1, slip: .35 },
  medium: { name: "Medium", pace: 2800, beam: 1, slip: .08 },
  hard:   { name: "Hard",   pace: 2000, beam: 4, slip: 0 },
};

/* ---------------------------------------------------------------------
   RULES — no screen, no clock. Boards are rows of 8 bits, as in dropOn().
   --------------------------------------------------------------------- */

/* Attacks grow through a round, so two careful players still finish it. */
function battleGrowth(ms) { return 1 + Math.max(0, ms - 60000) / 60000; }

function battleAttack(lines, combo, perfect, ms) {
  if (!lines) return 0;
  const chain = 1 + .25 * Math.min(Math.max(combo - 1, 0), 6);
  return Math.floor((BATTLE_ATTACK[Math.min(lines, 4)] * chain + (perfect ? BATTLE_PERFECT : 0)) * battleGrowth(ms));
}

/* Empty cells for up to n stones. A stone never completes a line. */
function battleStoneCells(rows, n, random) {
  const next = rows.slice(), cells = [], empty = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (!(next[r] >> c & 1)) empty.push([r, c]);
  for (let i = empty.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [empty[i], empty[j]] = [empty[j], empty[i]];
  }
  for (const [r, c] of empty) {
    if (cells.length >= n) break;
    const row = next[r] | 1 << c;
    if (row === 255 || next.every((bits, i) => i === r || bits >> c & 1)) continue;
    next[r] = row;
    cells.push([r, c]);
  }
  return cells;
}

/* Take n stones off the front of a queue; returns how many there were. */
function battleTake(queue, n) {
  let taken = 0;
  while (queue.length && taken < n) {
    const part = Math.min(queue[0].n, n - taken);
    taken += part;
    queue[0].n -= part;
    if (!queue[0].n) queue.shift();
  }
  return taken;
}
function battleWaiting(queue) { return queue.reduce((sum, a) => sum + a.n, 0); }

function battleSpots(rows, piece, visit) {
  for (let r = 0; r <= 8 - piece.rows.length; r++) for (let c = 0; c <= 8 - piece.width; c++)
    if (fitsAt(rows, piece, r, c) && visit(r, c) === false) return;
}
function battleFits(rows, shapes) {
  return shapes.some(shape => {
    let fits = false;
    battleSpots(rows, shapeRows(shape), () => { fits = true; return false; });
    return fits;
  });
}
const BATTLE_FREE = [0, 0, 0, 0, 0, 0, 0, 0];   // no cell survives a clear here
function battleHandWorks(rows, shapes, budget = { left: 5000 }) {
  if (!shapes.length) return true;
  return shapes.some((shape, k) => {
    const piece = shapeRows(shape), rest = shapes.filter((_, i) => i !== k);
    let works = false;
    battleSpots(rows, piece, (r, c) => {
      if (budget.left-- <= 0) return false;
      works = battleHandWorks(dropOn(rows, BATTLE_FREE, piece, r, c).rows, rest, budget);
      return !works;
    });
    return works;
  });
}

/* Both players draw from the same list of hands (same seed, same turn) and
   get the first one their own board can take, so luck is shared. */
function battleHand(rows, seed, turn) {
  const random = mulberry32(seed + turn * 7919);
  const weight = p => p.w * (p.share || 1) * (p.name.startsWith("cornS") ? .3 : 1);
  const total = PIECES.reduce((sum, p) => sum + weight(p), 0);
  const draw = () => {
    let roll = random() * total;
    return PIECES.find(p => (roll -= weight(p)) <= 0) || PIECES[0];
  };
  let spare = null;
  for (let i = 0; i < 16; i++) {
    const hand = [draw(), draw(), draw()];
    if (battleHandWorks(rows, hand)) return hand;
    if (!spare && battleFits(rows, hand)) spare = hand;
  }
  return spare || [draw(), draw(), draw()];
}

/* ---------------------------------------------------------------------
   THE COMPUTER — tries every spot for its pieces and keeps the tidiest board
   --------------------------------------------------------------------- */
const BATTLE_ROOM = [[7, 7, 7], [31], [1, 1, 1, 1, 1]].map(rows => ({ rows, width: rows[0] === 31 ? 5 : rows[0] === 7 ? 3 : 1 }));
function battleScore(rows) {
  let score = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const on = rows[r] >> c & 1;
    if (on) score -= 1;
    if (c < 7 && on !== (rows[r] >> (c + 1) & 1)) score -= .7;
    if (r < 7 && on !== (rows[r + 1] >> c & 1)) score -= .7;
  }
  for (const piece of BATTLE_ROOM) {
    let fits = false;
    battleSpots(rows, piece, () => { fits = true; return false; });
    if (!fits) score -= 6;
  }
  return score;
}
/* The next move for a hand: { slot, r, c }, or null when nothing fits. */
function battlePlan(rows, hand, level, random) {
  const moves = (state) => {
    const found = [];
    hand.forEach((shape, slot) => {
      if (!shape || state.used & 1 << slot) return;
      const piece = shapeRows(shape);
      battleSpots(state.rows, piece, (r, c) => {
        const drop = dropOn(state.rows, BATTLE_FREE, piece, r, c);
        const gain = state.gain + (drop.lines ? 4 + 5 * drop.lines : 0);
        found.push({ rows: drop.rows, used: state.used | 1 << slot, gain, score: gain + battleScore(drop.rows),
          first: state.first || { slot, r, c } });
      });
    });
    return found;
  };
  let states = moves({ rows, used: 0, gain: 0, first: null });
  if (!states.length) return null;
  if (random() < level.slip) return states[Math.floor(random() * states.length)].first;
  const better = (a, b) => b.score - a.score;
  states.sort(better);
  if (level.beam === 1) return states[0].first;
  for (let depth = hand.filter(Boolean).length; depth > 1; depth--) {
    const next = states.slice(0, level.beam).flatMap(moves);
    if (!next.length) break;              // no way to place them all: take the best single move
    states = next.sort(better);
  }
  return states[0].first;
}

/* ---------------------------------------------------------------------
   THE MATCH
   --------------------------------------------------------------------- */
const Battle = {
  match: null,      // { level, wins: [you, computer], round, sent, blocked, bestCombo, ... }
  ticker: null,

  /* ----- menu ----- */
  open() {
    const record = this.record(), chosen = BATTLE_LEVELS[record.level] ? record.level : "easy";
    const old = document.getElementById("difficulty-picker");
    if (old) old.innerHTML = "";
    introCard();
    document.getElementById("intro-title").textContent = "Battle";
    document.getElementById("intro-moves").textContent = "First to win " + BATTLE_WINS + " rounds.";
    document.getElementById("intro-tip-wrap").innerHTML = "";
    const list = document.getElementById("intro-objs");
    list.innerHTML = "";
    for (const line of [
      "Clear lines to throw stones at the other board. Combos throw more.",
      "Stones coming? Clear a line to block them.",
      "No piece fits? You lose the round."]) {
      const row = document.createElement("div");
      row.className = "intro-obj";
      row.innerHTML = '<div class="pip bt-stone"></div><span></span>';
      row.lastChild.textContent = line;
      list.append(row);
    }
    const online = record.online === true;
    const against = document.createElement("div");
    against.className = "difficulty-options bt-against";
    against.setAttribute("role", "group");
    against.setAttribute("aria-label", "Play against");
    for (const [text, value] of [["Computer", false], ["Online", true]]) {
      this.button(against, text, value === online ? "primary" : "secondary", () => { record.online = value; persist(); this.open(); });
      against.lastChild.setAttribute("aria-pressed", String(value === online));
    }
    list.prepend(against);
    const scrim = document.getElementById("intro-scrim"), buttons = document.getElementById("intro-buttons");
    buttons.innerHTML = "";
    this.button(buttons, "Back", "secondary", closeLevelIntro);
    scrim.classList.add("open");
    if (online) { BattleNet.menu(list, buttons); return; }
    const levels = document.createElement("div");
    levels.className = "difficulty-options";
    levels.setAttribute("role", "group");
    levels.setAttribute("aria-label", "Computer level");
    for (const id in BATTLE_LEVELS) {
      const button = document.createElement("button");
      button.className = "modal-btn " + (id === chosen ? "primary" : "secondary");
      button.setAttribute("aria-pressed", String(id === chosen));
      button.textContent = BATTLE_LEVELS[id].name;
      const wins = document.createElement("small");
      wins.textContent = (record.wins[id] || 0) + (record.wins[id] === 1 ? " win" : " wins");
      button.append(wins);
      button.onclick = () => { record.level = id; persist(); this.open(); };
      levels.append(button);
    }
    list.append(levels);
    this.button(buttons, "Start", "primary", () => { scrim.classList.remove("open"); this.start(chosen); });
  },
  button(parent, text, look, action) {
    const el = document.createElement("button");
    el.className = "modal-btn " + look;
    el.textContent = text;
    el.onclick = action;
    parent.append(el);
  },
  /* kept on this phone */
  record() {
    const saved = P.battle && typeof P.battle === "object" ? P.battle : {};
    P.battle = { level: saved.level || "easy", online: saved.online === true, wins: saved.wins && typeof saved.wins === "object" ? saved.wins : {} };
    return P.battle;
  },

  /* ----- a match ----- */
  start(levelId) {
    this.enter({ level: BATTLE_LEVELS[levelId], levelId, name: "Computer" });
    this.nextRound();
    this.ready();
  },
  startOnline(name) {
    this.enter({ online: true, name, phase: "count", left: 3000, clock: 0, incoming: [], foe: { grid: [], hand: [], incoming: [] } });
    streak = 0; combo = comboChances = 0;
    levelDone = false;
    busy = true;
    grid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
    tray = [null, null, null];             // the server deals
    updateStreakBadge();
    updateHUD();
    render();
    this.ready();
  },
  enter(match) {
    if (this.match && !match.online) this.stop(); else this.clean();
    hideToast();
    finishClear();
    mode = "battle";
    level = null; movesLeft = null; held = null;
    disarmPowerup();
    iceHP = {}; gemCells = {}; crateCells = {}; resetTricks(); targets = []; objectives = [];
    levelScore = 0; surgeCharge = 0; openingTraysLeft = 0;
    this.match = { wins: [0, 0], sent: 0, blocked: 0, bestCombo: 0, ...match };
    objRows.innerHTML = "";
  },
  ready() {
    updateSurgeHUD();
    document.getElementById("map-screen").classList.remove("open");
    document.body.classList.remove("on-map");
    sizeBoard();
    requestAnimationFrame(sizeBoard);
    this.last = performance.now();
    this.ticker = setInterval(() => this.tick(), 100);
  },
  restart() {
    if (this.match.online) toast("An online battle can't be started over"); else this.start(this.match.levelId);
  },
  stop() {
    if (this.match && this.match.online) BattleNet.quit();
    this.clean();
  },
  clean() {
    this.stay();
    clearInterval(this.ticker);
    this.ticker = null;
    this.match = null;
    document.querySelectorAll(".bt-call,.bt-shot").forEach(el => el.remove());
    boardEl.classList.remove("no-room");
    boardEl.parentElement.classList.remove("bt-danger");
  },
  nextRound() {
    const m = this.match;
    m.phase = "count"; m.left = 3000; m.said = null;
    m.clock = 0;                          // ms played in this round
    m.seed = Math.floor(Math.random() * 2 ** 31);
    m.incoming = []; m.turn = 0; m.lines = stats.linesCleared;
    m.foe = { grid: Array.from({ length: 8 }, () => Array(8).fill(null)), hand: [], incoming: [],
      turn: 0, combo: 0, chances: 0, next: m.level.pace };
    this.foeDeal();
    streak = 0; combo = comboChances = 0;
    levelDone = false;
    busy = true;                          // until the countdown ends
    grid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
    dealTray();
    boardEl.classList.remove("no-room");
    updateStreakBadge();
    updateHUD();
    render();
  },

  /* The phone's Back button must not give an online battle away: it opens the pause menu. */
  holdBack() {
    if (!this.live()) return false;
    if (document.getElementById("bt-leave")) this.stay(); else openSettings();
    return true;
  },
  /* an online battle that leaving would give away */
  live() {
    return !!this.match && !!this.match.online && this.match.phase !== "done" && !document.body.classList.contains("on-map");
  },
  /* Home and Map: ask first when that would lose the battle. */
  home() {
    if (!this.live()) { openMap(); return; }
    this.stay();
    const scrim = document.createElement("div");
    scrim.className = "scrim open";
    scrim.id = "bt-leave";
    scrim.innerHTML = '<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="bt-leave-title" aria-describedby="bt-leave-text">' +
      '<div class="modal-head"><h2 id="bt-leave-title">Leave the battle?</h2></div>' +
      '<p class="modal-sub" id="bt-leave-text"></p><div class="modal-btn-row"></div></div>';
    scrim.querySelector("p").textContent = "If you leave now, " + this.match.name + " wins. The battle keeps going while you decide.";
    const row = scrim.querySelector(".modal-btn-row");
    this.button(row, "Leave", "secondary", () => { this.stay(); openMap(); });
    this.button(row, "Keep playing", "primary", () => this.stay());
    document.body.append(scrim);
    row.lastChild.focus();
  },
  stay() { document.getElementById("bt-leave")?.remove(); },

  /* A battle stands still while a menu is open or the app is in the background. */
  paused() {
    return document.hidden || document.body.classList.contains("on-map") ||
      !!document.querySelector(".scrim.open, dialog[open]");
  },
  tick() {
    const now = performance.now(), ms = Math.min(250, now - this.last), m = this.match;
    this.last = now;
    if (!m || (!m.online && this.paused())) return;     // a real opponent does not wait
    if (m.phase === "play") { if (!m.online) this.play(m, ms); return; }
    m.left -= ms;
    if (m.phase === "count") {
      const n = Math.ceil(m.left / 1000);
      if (m.left <= 0) {
        if (m.online) return;               // the server says when
        m.phase = "play"; busy = false;
        this.call("Go!", 700);
        SFX.coin();
      } else if (n !== m.said) {
        m.said = n;
        this.call(n === 3 ? "Round " + (m.wins[0] + m.wins[1] + 1) : String(n), 950);
        SFX.tick(0);
      }
    } else if (m.phase === "over" && !m.online && m.left <= 0) {
      if (Math.max(...m.wins) >= BATTLE_WINS) this.result(); else this.nextRound();
    }
  },
  play(m, ms) {
    m.clock += ms;
    m.foe.next -= ms;
    if (m.foe.next <= 0) {
      m.foe.next = m.level.pace * (.7 + Math.random() * .6);
      this.foeMove();
      if (m.phase !== "play") return;
    }
    // Stones that waited too long land without a placement, but never under a finger.
    if (m.incoming.length && m.clock - m.incoming[0].at >= BATTLE_FORCE_MS && !busy && !drag) {
      this.land(m);
      render();
      if (!trayHasMove()) { this.roundOver(false); return; }
    }
    this.hud();
  },

  /* ----- your side: called by index.html ----- */
  deal() {
    const m = this.match;
    if (m.online) return [null, null, null];
    return battleHand(boardRows(), m.seed, m.turn++).map(shape => this.piece(shape));
  },
  piece(shape) { return { id: ++pieceId, shape, color: COLORS[Math.floor(Math.random() * COLORS.length)] }; },
  /* as soon as a piece is placed */
  placed(piece, r, c) {
    if (this.match && this.match.online) BattleNet.place(tray.indexOf(piece), r, c, piece.color);
  },
  /* after every piece you place, once its clears are done and a new hand is dealt */
  afterTurn() {
    const m = this.match;
    if (m && m.online) { BattleNet.settle(); render(); busy = m.phase !== "play"; return; }
    if (!m || m.phase !== "play") { render(); return; }
    const lines = stats.linesCleared - m.lines;
    m.lines = stats.linesCleared;
    if (lines) {
      m.bestCombo = Math.max(m.bestCombo, combo);
      const power = battleAttack(lines, combo, boardRows().every(row => !row), m.clock);
      const blocked = battleTake(m.incoming, power);
      m.blocked += blocked;
      m.sent += power - blocked;
      if (blocked) this.call("Blocked " + blocked, 800, "small");
      if (power > blocked) {
        m.foe.incoming.push({ n: power - blocked, at: m.clock });
        this.shot(boardEl, document.getElementById("bt-foe"), power - blocked);
      }
    } else this.land(m, true);
    render();
    this.hud();
    if (!trayHasMove()) this.roundOver(false);
  },
  land(m, armedOnly) {
    const armed = m.incoming.filter(a => !armedOnly || m.clock - a.at >= BATTLE_ARM_MS);
    const n = battleTake(m.incoming, Math.min(BATTLE_MAX_DROP, battleWaiting(armed)));
    if (!n) return;
    const cells = battleStoneCells(boardRows(), n, Math.random);
    cells.forEach(([r, c]) => { grid[r][c] = STONE_COLOR; });
    render();
    cells.forEach(([r, c]) => cellAt(r, c).classList.add("settle"));
    SFX.boom();
    haptic("crash");
  },

  /* ----- the computer's side ----- */
  foeRows() { return this.match.foe.grid.map(row => row.reduce((bits, cell, c) => cell ? bits | 1 << c : bits, 0)); },
  foeDeal() {
    const { foe, seed } = this.match;
    foe.hand = battleHand(this.foeRows(), seed, foe.turn++);
  },
  foeMove() {
    const m = this.match, foe = m.foe;
    const move = battlePlan(this.foeRows(), foe.hand, m.level, Math.random);
    if (!move) { this.roundOver(true); return; }
    const color = COLORS[Math.floor(Math.random() * COLORS.length)], piece = shapeRows(foe.hand[move.slot]);
    const drop = dropOn(this.foeRows(), BATTLE_FREE, piece, move.r, move.c);
    for (const [r, c] of foe.hand[move.slot].cells) foe.grid[move.r + r][move.c + c] = color;
    foe.grid = foe.grid.map((row, r) => row.map((cell, c) => drop.rows[r] >> c & 1 ? cell : null));
    foe.hand[move.slot] = null;
    if (drop.lines) {
      foe.combo++; foe.chances = COMBO_CHANCES;
      const power = battleAttack(drop.lines, foe.combo, drop.rows.every(row => !row), m.clock);
      const sent = power - battleTake(foe.incoming, power);
      if (sent) {
        m.incoming.push({ n: sent, at: m.clock });
        this.shot(document.getElementById("bt-foe"), boardEl, sent);
        haptic("send");
      }
    } else {
      if (foe.combo && --foe.chances <= 0) foe.combo = 0;
      const armed = foe.incoming.filter(a => m.clock - a.at >= BATTLE_ARM_MS);
      const n = battleTake(foe.incoming, Math.min(BATTLE_MAX_DROP, battleWaiting(armed)));
      for (const [r, c] of battleStoneCells(this.foeRows(), n, Math.random)) foe.grid[r][c] = STONE_COLOR;
    }
    if (foe.hand.every(shape => !shape)) this.foeDeal();
    if (!battleFits(this.foeRows(), foe.hand.filter(Boolean))) this.roundOver(true);
  },

  /* ----- rounds and result ----- */
  roundOver(won) {
    const m = this.match;
    cancelDrag();
    finishClear();
    if (m.phase !== "play") return;       // that last clear ended it
    m.phase = "over"; m.left = 1900;
    m.wins[won ? 0 : 1]++;
    m.lost = won ? 1 : 0;
    busy = true; levelDone = true;
    this.showRound(won);
  },
  showRound(won, why) {
    boardEl.parentElement.classList.remove("bt-danger");
    if (won) { SFX.win(); this.call("Round won!", 1700); }
    else { SFX.fail(); boardEl.classList.add("no-room"); this.call(why || "No room left", 1700); }
    haptic("over");
    this.hud();
  },
  result() {
    const m = this.match, won = m.wins[0] > m.wins[1];
    this.ended(won ? "You won the battle!" : "The computer won", "", won, true);
  },
  /* `rematch`: the other player is still there. */
  ended(title, note, won, rematch) {
    const m = this.match, record = this.record(), kind = m.online ? "online" : m.levelId;
    this.stay();
    clearInterval(this.ticker);
    m.phase = "done";
    busy = true; levelDone = true;
    if (won) { window.Missions?.add("battle"); record.wins[kind] = (record.wins[kind] || 0) + 1; persist(); }
    document.querySelectorAll(".bt-call").forEach(el => el.remove());
    const scrim = document.getElementById("end-scrim"), buttons = document.getElementById("end-buttons");
    document.getElementById("end-title").textContent = title;
    document.getElementById("end-body").innerHTML =
      '<div class="res ' + (won ? "res-win" : "res-lose") + ' res-big">' + m.wins[0] + " \u2013 " + m.wins[1] + '</div><p class="end-sub" id="bt-note"></p>' +
      resultTiles([[m.sent, "Stones thrown"], [m.blocked, "Blocked"], [m.bestCombo, "Best combo"]]);
    document.getElementById("bt-note").textContent = note;
    buttons.innerHTML = "";
    const leave = action => () => { scrim.classList.remove("open"); action(); };
    this.button(buttons, "Map", "secondary", leave(openMap));
    this.button(buttons, m.online ? "New opponent" : "Change level", "secondary", leave(() => {
      openMap();
      this.open();
      if (m.online) BattleNet.ask({ t: "find" });
    }));
    if (!m.online) this.button(buttons, "Play again", "primary", leave(() => this.start(m.levelId)));
    else if (rematch) this.button(buttons, "Play again", "primary", e => {
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = "Waiting for " + m.name + "\u2026";
      BattleNet.again();
    });
    if (buttons.children[2]) buttons.children[2].id = "bt-again";
    document.querySelectorAll("#settings-scrim").forEach(el => el.classList.remove("open"));
    scrim.classList.add("open");
    if (won) confettiBurst(scrim.querySelector(".modal"));
  },
  /* online: the other player wants a rematch, or has gone */
  askedAgain(yes) {
    const button = document.getElementById("bt-again"), note = document.getElementById("bt-note");
    if (!this.match || !this.match.online || this.match.phase !== "done" || !button) return;
    note.textContent = this.match.name + (yes ? " wants to play again." : " has gone.");
    if (!yes) button.remove();
  },

  /* ----- drawing ----- */
  hud() {
    const m = this.match;
    if (!m) return;
    if (!document.getElementById("bt-foe")) {
      objRows.classList.remove("chips", "compact");
      objRows.innerHTML = '<div class="bt-hud"><div class="bt-side"><div class="bt-name"><span class="bt-who">You</span><span class="bt-wins" id="bt-my-wins"></span></div>' +
        '<div class="bt-coming" id="bt-coming"><b></b><span></span></div></div>' +
        '<div class="bt-side bt-right"><div class="bt-name"><span class="bt-who" id="bt-foe-name"></span><span class="bt-wins" id="bt-foe-wins"></span></div>' +
        '<div class="bt-coming" id="bt-foe-coming"><b></b><span></span></div></div>' +
        '<div class="bt-foe" id="bt-foe" role="img" aria-label="The other board">' + "<i></i>".repeat(64) + "</div></div>";
      document.getElementById("bt-foe-name").textContent = m.name;
    }
    const wins = (id, n) => {
      const el = document.getElementById(id), text = "\u25cf".repeat(n) + "\u25cb".repeat(BATTLE_WINS - n);
      if (el.textContent !== text) { el.textContent = text; el.setAttribute("aria-label", n + " rounds won"); }
    };
    wins("bt-my-wins", m.wins[0]); wins("bt-foe-wins", m.wins[1]);
    const coming = (id, queue, mine) => {
      const el = document.getElementById(id), n = battleWaiting(queue);
      const armed = !!n && m.clock - queue[0].at >= BATTLE_ARM_MS;
      el.classList.toggle("on", !!n && m.phase !== "over");
      el.classList.toggle("armed", armed);
      el.firstChild.textContent = n || "";
      el.lastChild.textContent = !n ? "" : mine ? (armed ? "Clear to block!" : "coming") : "coming";
      if (!mine && m.foe.away) { el.classList.add("on"); el.firstChild.textContent = ""; el.lastChild.textContent = "reconnecting"; }
      if (mine) boardEl.parentElement.classList.toggle("bt-danger", armed && m.phase === "play");
    };
    coming("bt-coming", m.incoming, true); coming("bt-foe-coming", m.foe.incoming);
    const board = document.getElementById("bt-foe");
    board.classList.toggle("lost", (m.phase === "over" || m.phase === "done") && m.lost === 1);
    m.foe.grid.flat().forEach((color, i) => {
      const cell = board.children[i];
      if (cell.dataset.color === (color || "")) return;
      cell.dataset.color = color || "";
      cell.className = !color ? "" : color === STONE_COLOR ? "on stone" : "on";
      cell.style.background = color || "";
    });
  },
  /* big words over the board */
  call(text, ms, look) {
    const wrap = boardEl.parentElement, el = document.createElement("div");
    wrap.querySelectorAll(".bt-call").forEach(old => old.remove());
    el.className = "bt-call " + (look || "");
    el.setAttribute("role", "status");
    el.textContent = text;
    wrap.append(el);
    setTimeout(() => el.remove(), ms);
  },
  /* a stone flying from one board to the other, with the number on it */
  shot(from, to, n) {
    if (!from || !to || clearMotionReduced()) return;
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), el = document.createElement("div");
    el.className = "bt-shot bt-stone";
    el.setAttribute("aria-hidden", "true");
    el.textContent = n;
    document.body.append(el);
    const at = (box, scale) => `translate(${box.left + box.width / 2 - 23}px, ${box.top + box.height / 2 - 23}px) scale(${scale})`;
    const done = () => el.remove();
    el.animate([{ transform: at(a, .6) }, { transform: at(a, 1.15), offset: .25 }, { transform: at(b, .8) }],
      { duration: 620, easing: "cubic-bezier(.4,0,.3,1)" }).onfinish = done;
    setTimeout(done, 900);
  },
};

const battleStyle = document.createElement("style");
battleStyle.textContent = `
.bt-hud{display:flex;align-items:center;gap:10px;width:100%;color:var(--text)}
.bt-side{flex:1 1 0;min-width:0;align-self:stretch;display:flex;flex-direction:column;justify-content:space-between;gap:6px}
.bt-side.bt-right{text-align:right}
.bt-name{font-size:14px;font-weight:600;line-height:1.35}
.bt-who{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bt-wins{display:block;font-size:15px;letter-spacing:3px;color:var(--gold)}
.bt-coming{height:40px;font-size:12px;line-height:1.2;white-space:nowrap;color:var(--text-dim);visibility:hidden}
.bt-coming.on{visibility:visible}
.bt-coming b:not(:empty)::before{content:"";display:inline-block;width:14px;height:14px;margin-right:6px;background:var(--art-stone) center/100% 100% no-repeat}
.bt-coming b{display:block;font-size:22px;line-height:1;margin-bottom:2px;color:var(--text);font-variant-numeric:tabular-nums}
#bt-coming.armed,#bt-coming.armed b{color:var(--invalid)}
.bt-foe{--c:clamp(8px,1.45dvh,12px);flex:none;display:grid;grid-template-columns:repeat(8,var(--c));grid-auto-rows:var(--c);gap:1px;padding:4px;border:1px solid var(--line);border-radius:8px;background:var(--bg-2)}
.bt-foe i{border-radius:2px;background:var(--cell)}
.bt-foe.lost{opacity:.4;filter:grayscale(1)}
body.minimalist .bt-foe i{background:var(--bg)}
body.minimalist .bt-foe i.on{background:var(--mono-tile)!important}
body.minimalist .bt-foe i.stone{background:var(--stone-mark)!important}
.bt-stone{background-image:var(--art-stone)!important}
.board-wrap.bt-danger{outline:3px solid var(--invalid);outline-offset:1px}
.board-wrap:has(.bt-call){position:relative}
.bt-call{position:absolute;z-index:6;left:50%;top:50%;transform:translate(-50%,-50%);padding:10px 22px;border-radius:14px;background:var(--panel);color:var(--text);border:1px solid var(--line);font-size:30px;font-weight:700;white-space:nowrap;pointer-events:none;animation:bt-call .22s ease-out}
.bt-call.small{top:12%;font-size:19px;padding:6px 14px}
@keyframes bt-call{from{opacity:0;transform:translate(-50%,-50%) scale(.7)}}
.bt-shot{position:fixed;z-index:80;left:0;top:0;width:46px;height:46px;display:grid;place-items:center;border-radius:10px;color:#fff;font-size:20px;font-weight:700;pointer-events:none;box-shadow:0 6px 16px rgba(0,0,0,.35)}
#intro-objs .difficulty-options button small{display:block;font-size:12px;font-weight:400;opacity:.8}
.bt-against{margin:0}
@media(max-height:620px){#intro-objs{gap:7px;margin:10px 0}#intro-objs .intro-obj{padding:7px 10px}}
.bt-join{margin:0}
.bt-join input{min-width:0;text-transform:uppercase}
.bt-join input::placeholder{text-transform:none;letter-spacing:0}
.bt-join .modal-btn{flex:0 0 auto}
.bt-wide{width:100%}
.bt-search{display:flex;justify-content:center;gap:8px;padding:26px 0}
.bt-search i{width:22px;height:22px;border-radius:6px;background:var(--gold);animation:bt-search 1.2s ease-in-out infinite}
.bt-search i:nth-child(2){animation-delay:.15s}.bt-search i:nth-child(3){animation-delay:.3s}
@keyframes bt-search{0%,60%,100%{transform:none;opacity:.4}30%{transform:translateY(-10px);opacity:1}}
#bt-note:empty{display:none}
body .play-buttons #map-battle{background:var(--panel);color:var(--text);border:1px solid var(--line)}
@media(prefers-reduced-motion:reduce){.bt-call,.bt-search i{animation:none}}
`;
document.head.append(battleStyle);
document.getElementById("map-battle").addEventListener("click", () => Battle.open());
