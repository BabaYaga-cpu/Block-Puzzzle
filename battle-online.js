/* =====================================================================
   ONLINE BATTLES — the battle of battle.js against a real person.
   ---------------------------------------------------------------------
   The server runs the match: it deals the pieces, checks every move, throws
   the stones and says who won. A move shows here at once and is sent off; the
   server answers with the whole match as it now stands, and that always wins.
   Moves are numbered, so an answer that is behind the player's own moves is
   not drawn over them.
   Messages: docs/ONLINE-BATTLES.md in the block-puzzle-backend repository.
   ===================================================================== */
"use strict";

const BattleNet = {
  PROTOCOL: 1,
  socket: null,
  state: "off",       // "off" | "calling" | "ready" | "waiting" | "match" | "back" (getting back into a match)
  wish: null,         // what to ask for once connected: { t: "find" } ...
  moves: 0,           // pieces placed in this round, counted like the server does
  round: 0,
  pending: null,      // a newer match state that waits for a clear animation
  heard: 0, asked: 0, // last message from, and last ping to, the server
  backUntil: 0,
  lastSeen: 0,        // clock time of the last message; keeps counting while the phone sleeps
  goneSince: 0,       // lastSeen when the line dropped
  retried: false,     // one new sign-in per call
  watcher: null,

  /* ----- menu ----- */
  code: "",
  /* the "Online" half of the battle menu */
  menu(list, buttons) {
    const row = document.createElement("form");
    row.className = "ref-row bt-join";
    row.innerHTML = '<input id="bt-code" maxlength="5" placeholder="Friend\'s code" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Friend\'s code">' +
      '<button class="modal-btn secondary" id="bt-join">Join</button>';
    row.onsubmit = e => {
      e.preventDefault();
      const code = document.getElementById("bt-code").value.trim().toUpperCase();
      if (code.length === 5) this.ask({ t: "join", code }); else toast("Codes have 5 letters and numbers");
    };
    const host = document.createElement("div");
    Battle.button(host, "Make a code for a friend", "secondary bt-wide", () => this.ask({ t: "host" }));
    list.append(row, host);
    Battle.button(buttons, "Find opponent", "primary", () => this.ask({ t: "find" }));
  },
  /* the same window while we wait: title, big text, small text */
  show(title, big, small, extra) {
    introCard();
    document.getElementById("intro-title").textContent = title;
    document.getElementById("intro-moves").textContent = small;
    const list = document.getElementById("intro-objs"), buttons = document.getElementById("intro-buttons");
    list.innerHTML = "";
    if (big) {
      const box = document.createElement("div");
      box.className = "ref-code-box";
      box.id = "bt-my-code";
      box.textContent = big;
      list.append(box);
    } else list.insertAdjacentHTML("beforeend", '<div class="bt-search" aria-hidden="true"><i></i><i></i><i></i></div>');
    buttons.innerHTML = "";
    Battle.button(buttons, "Cancel", "secondary", () => { this.quit(); Battle.open(); });
    if (extra) Battle.button(buttons, extra[0], "primary", extra[1]);
    document.getElementById("intro-scrim").classList.add("open");
  },
  /* No way back into the match. The server gives it to the other player after 20 seconds. */
  lost() {
    if (Date.now() - this.goneSince < 20000) { this.failed("The connection was lost, so the battle ended."); return; }
    this.quit();
    Battle.ended("You lost the battle", "You were disconnected for more than 20 seconds, so it counts as a loss.", false);
  },
  failed(text) {
    this.quit();
    if (Battle.match && Battle.match.online) { Battle.ended("The battle stopped", text, false); return; }
    if (document.getElementById("intro-scrim").classList.contains("open")) Battle.open();
    toast(text);
  },

  /* ----- connection ----- */
  ask(wish) {
    this.wish = wish;
    if (this.state === "ready") { this.send(wish); return; }
    this.quit();
    this.wish = wish;
    this.retried = false;
    this.state = "calling";
    this.show("Connecting\u2026", "", "One moment.");
    this.watch();
    this.since = performance.now();
    this.connect();
  },
  async connect() {
    const wanted = this.state;
    if (!NET.access) await netBoot();
    if (this.state !== wanted || this.socket) return;       // cancelled meanwhile
    if (!NET.access) { if (wanted === "calling") this.failed("Can't reach the server. Check your internet and try again."); return; }
    let socket;
    try { socket = new WebSocket(NET.base.replace(/^http/, "ws") + "/battle/ws"); }
    catch (_) { this.closed(null); return; }
    this.socket = socket;
    socket.onopen = () => socket.send(JSON.stringify({ t: "hello", v: this.PROTOCOL, token: NET.access }));
    socket.onmessage = e => {
      if (socket !== this.socket) return;
      this.heard = performance.now();
      this.lastSeen = Date.now();
      let message;
      try { message = JSON.parse(e.data); } catch (_) { return; }
      this.got(message);
    };
    socket.onclose = () => this.closed(socket);
  },
  send(message) {
    if (this.socket && this.socket.readyState === 1) this.socket.send(JSON.stringify(message));
  },
  hangUp() {
    const socket = this.socket;
    this.socket = null;
    if (socket) try { socket.close(); } catch (_) {}
  },
  /* Leave everything: a queue, a code or a match. */
  quit() {
    if (this.state === "match") this.send({ t: "leave" });
    this.state = "off";
    this.wish = this.pending = null;
    clearInterval(this.watcher);
    this.watcher = null;
    this.hangUp();
  },
  closed(socket) {
    if (socket !== this.socket) return;                     // one we hung up on
    this.socket = null;
    if (this.state === "match" && Battle.match && Battle.match.phase === "done") {   // the result stands; only the rematch is gone
      this.quit();
      Battle.askedAgain(false);
      return;
    }
    if (this.state === "match") {
      this.state = "back";
      this.goneSince = this.lastSeen;
      this.backUntil = performance.now() + 25000;           // the server waits 20 seconds
      busy = true;
      cancelDrag();
      Battle.call("Reconnecting\u2026", 25000, "small");
    }
    if (this.state === "back") {
      if (performance.now() < this.backUntil) setTimeout(() => { if (this.state === "back" && !this.socket) this.connect(); }, 1200);
      else this.lost();
    } else if (this.state !== "off") this.failed("Can't reach the server. Check your internet and try again.");
  },
  /* Twice a second: notice a dead line, a closed window and a slow server. */
  watch() {
    clearInterval(this.watcher);
    this.heard = performance.now();
    this.watcher = setInterval(() => {
      const now = performance.now(), quiet = now - this.heard;
      if (["calling", "ready", "waiting"].includes(this.state) && !document.getElementById("intro-scrim").classList.contains("open")) { this.quit(); return; }
      if (this.state === "calling") {
        if (now - this.since > 90000) this.failed("The server didn't answer. Please try again.");
        else if (now - this.since > 5000) document.getElementById("intro-moves").textContent = "Waking the server up. This can take a minute.";
        return;
      }
      if (this.state === "back") {
        if (now >= this.backUntil) this.lost();
        return;
      }
      if (now - this.asked > 4000) { this.asked = now; this.send({ t: "ping" }); }
      if (quiet > 10000 && this.socket) { const dead = this.socket; this.heard = now; try { dead.close(); } catch (_) {} this.closed(dead); }
    }, 500);
  },

  /* ----- messages ----- */
  got(m) {
    if (m.t === "hi") {
      if (this.state === "back" && !m.playing) { this.lost(); return; }
      if (this.state === "calling") { this.state = "ready"; if (!m.playing) this.send(this.wish); }
    } else if (m.t === "waiting") {
      this.state = "waiting";
      this.show("Looking for an opponent\u2026", "", "You'll start as soon as somebody joins.",
        ["Play the computer", () => { this.quit(); document.getElementById("intro-scrim").classList.remove("open"); Battle.start(Battle.record().level); }]);
    } else if (m.t === "code") {
      this.state = "waiting";
      this.show("Your code", m.code, "Your friend taps Battle, Online, and types this code. It works for 15 minutes.", ["Share", () => this.share(m.code)]);
    } else if (m.t === "nocode") {
      this.quit();
      Battle.open();
      toast("That code doesn't work any more. Ask for a new one.");
    } else if (m.t === "match") this.begin(m);
    else if (m.t === "state") this.update(m);
    else if (m.t === "again") Battle.askedAgain(true);
    else if (m.t === "closed") { this.quit(); Battle.askedAgain(false); }
    else if (m.t === "error") this.refused(m.code);
  },
  async refused(code) {
    this.hangUp();
    if (code === "signin" && !this.retried) {               // sign-ins last 15 minutes
      this.retried = true;
      const state = this.state;
      NET.access = null;
      if (!await netRefresh()) await netBoot();
      if (this.state === state) this.connect();
      return;
    }
    this.failed({
      off: "Online battles aren't open yet.",
      update: "Update the game to play online.",
      banned: "This account can't play online.",
      replaced: "This account is playing on another phone.",
    }[code] || "Can't reach the server. Please try again.");
  },
  share(code) {
    const text = "Battle me in GridShift! Tap Battle, Online, and type " + code;
    if (navigator.share) navigator.share({ title: "GridShift", text }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => toast("Code copied"), () => toast("Your code is " + code));
    else toast("Your code is " + code);
  },

  /* ----- the match ----- */
  begin(m) {
    const back = this.state === "back" && Battle.match && Battle.match.online;
    this.state = "match";
    this.retried = false;
    this.pending = null;
    if (back) { document.querySelectorAll(".bt-call").forEach(el => el.remove()); this.round = 0; return; }   // draw all of the next state
    this.round = this.moves = 0;
    document.querySelectorAll("#intro-scrim,#end-scrim,#settings-scrim").forEach(el => el.classList.remove("open"));
    Battle.startOnline(String(m.foe));
  },
  /* A placed piece, before index.html has cleared anything. */
  place(slot, r, c, color) {
    this.send({ t: "place", n: this.moves++, slot, r, c, colour: Math.max(0, COLORS.indexOf(color)) });
  },
  update(m) {
    const match = Battle.match;
    if (!match || !match.online || this.state !== "match") return;
    match.name = match.name || "Opponent";
    for (const e of m.events) {
      if (e.kind === "send") Battle.shot(e.mine ? boardEl : document.getElementById("bt-foe"), e.mine ? document.getElementById("bt-foe") : boardEl, e.count);
      if (e.kind === "send" && !e.mine) haptic("send");
      if (e.kind === "block" && e.mine) Battle.call("Blocked " + e.count, 800, "small");
    }
    match.wins = [m.you.wins, m.foe.wins];
    match.sent = m.you.sent; match.blocked = m.you.blocked; match.bestCombo = m.you.best;
    const queue = side => side.coming ? [{ n: side.coming, at: side.armed ? -Infinity : 0 }] : [];
    match.incoming = queue(m.you);
    match.foe.incoming = queue(m.foe);
    match.foe.away = m.foe.away;
    match.foe.grid = this.grid(m.foe.grid);
    const fresh = m.round !== this.round;
    if (fresh || m.refused || m.you.n >= this.moves) {
      if (fresh || m.refused) finishClear();
      this.round = m.round;
      this.moves = m.you.n;
      this.pending = m;
      if (!pendingClear) this.settle();
    }
    this.phase(m);
    Battle.hud();
  },
  grid(cells, old) {
    return Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => {
      const cell = cells[r * 8 + c], had = old && old[r][c];
      return cell === "." ? null : cell === "s" ? STONE_COLOR : had && had !== STONE_COLOR ? had : COLORS[Number(cell) % COLORS.length];
    }));
  },
  /* Take over the server's board. Pieces that are still there keep their place under the finger. */
  settle() {
    const m = this.pending;
    this.pending = null;
    if (!m) return;
    const next = this.grid(m.you.grid, grid), stones = [];
    next.forEach((row, r) => row.forEach((color, c) => { if (color === STONE_COLOR && grid[r][c] !== STONE_COLOR) stones.push([r, c]); }));
    grid = next;
    tray = m.you.hand.map((name, i) => {
      if (!name) return null;
      if (tray[i] && tray[i].shape.name === name) return tray[i];
      const used = tray.filter(Boolean).map(p => p.color), free = COLORS.filter(color => !used.includes(color));
      const piece = Battle.piece(PIECES.find(p => p.name === name));
      if (free.length) piece.color = free[(i * 2 + this.moves) % free.length];
      return piece;
    });
    combo = m.you.combo; comboChances = m.you.chances;
    updateStreakBadge();
    render();
    if (stones.length) {
      stones.forEach(([r, c]) => cellAt(r, c).classList.add("settle"));
      SFX.boom();
      haptic("crash");
    }
    if (drag && drag.lastPoint) { drag.lastR = null; updateDragPosition(drag.lastPoint); }
  },
  phase(m) {
    const match = Battle.match;
    if (m.phase === "count") {
      if (match.phase !== "count") { match.said = null; boardEl.classList.remove("no-room"); updateHUD(); }
      match.left = m.left; busy = true; levelDone = false;
    } else if (m.phase === "play") {
      if (match.phase === "count") { Battle.call("Go!", 700); SFX.coin(); }
      busy = !!pendingClear; levelDone = false;
    } else {
      const ended = match.phase === "play";
      busy = true; levelDone = true;
      if (ended) { cancelDrag(); match.lost = m.lost ? 0 : 1; Battle.showRound(!m.lost, m.lost && m.why === "rounds" && trayHasMove() ? "Too slow!" : ""); }
      if (m.phase === "done" && match.phase !== "done") {
        match.phase = "done";
        const why = { left: match.name + " left the battle.", away: match.name + " lost the connection." }[m.why];
        Battle.ended(m.lost ? match.name + " won" : "You won the battle!", m.lost ? "" : why || "", !m.lost, m.why === "rounds");
        return;
      }
    }
    match.phase = m.phase;
  },
  again() { this.send({ t: "again" }); },
};
document.addEventListener("visibilitychange", () => { if (!document.hidden && BattleNet.state === "match") BattleNet.send({ t: "ping" }); });
