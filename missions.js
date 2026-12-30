/* =====================================================================
   DAILY MISSIONS — three small goals a day, paid in coins on their own.
   ---------------------------------------------------------------------
   Everyone gets the same three on the same (UTC) day, like the Daily.
   The server grants the coins: POST /economy/mission {day, slot}, with
   the same fixed amounts as MISSION_COINS. Missions stay hidden until
   the server says it knows them (`missions` in GET /save), so no player
   earns coins the server would not grant.
   Progress is counted by Missions.add (totals) and Missions.best (peaks),
   called from index.html and battle.js. Loaded after index.html's script.
   ===================================================================== */
"use strict";

const MISSION_COINS = [20, 30, 50];
const MISSION_POOL = [
  [["lines", 20, "Clear 20 lines"], ["pieces", 80, "Place 80 pieces"], ["wins", 1, "Win a Journey level"]],
  [["multi", 5, "Clear 2 or more lines at once, 5 times"], ["combo", 5, "Reach a combo of 5"],
   ["wins", 3, "Win 3 Journey levels"], ["triple", 1, "Clear 3 lines with one piece"]],
  [["classic", 1000, "Score 1,000 in one Classic game"], ["daily", 1, "Win the Daily challenge"],
   ["battle", 1, "Win a battle"], ["combo", 8, "Reach a combo of 8"], ["lines", 80, "Clear 80 lines"]],
];

/* The pools have 3, 4 and 5 entries, so the same three only return after 60 days. */
function missionsFor(day) {
  const n = Date.UTC(Math.floor(day / 10000), Math.floor(day / 100) % 100 - 1, day % 100) / 86400000;
  return MISSION_POOL.map(pool => pool[n % pool.length]);
}

const Missions = {
  /* today's progress, started afresh when the day changes */
  today() {
    const day = dailySeed();
    if (!P.missions || P.missions.day !== day) P.missions = { ...P.missions, day, progress: [0, 0, 0], paid: [] };
    return P.missions;
  },
  add(kind, n = 1) { this.count(kind, had => had + n); },
  best(kind, value) { this.count(kind, had => Math.max(had, value)); },
  count(kind, next) {
    if (!P.missions || !P.missions.on) return;
    const m = this.today();
    missionsFor(m.day).forEach(([k, goal, text], slot) => {
      if (k !== kind || m.paid.includes(slot)) return;
      m.progress[slot] = Math.min(goal, next(m.progress[slot]));
      if (m.progress[slot] >= goal) this.pay(m, slot, text);
    });
  },
  pay(m, slot, text) {
    m.paid.push(slot);
    coins += MISSION_COINS[slot];
    P.totals.coinsEarned += MISSION_COINS[slot];
    persist();
    netEconomy("mission", { day: m.day, slot });   // asking twice pays once
    this.showCoins();
    this.draw();
    toast("Mission done: " + text + " · +" + MISSION_COINS[slot] + " coins");
  },
  showCoins() {
    for (const id of ["coin-count", "map-coin-count"]) document.getElementById(id).textContent = coins.toLocaleString();
  },
  /* `granted` is {"20261230": [0, 2]}, or undefined from a server without missions */
  fromServer(granted) {
    const m = this.today();
    m.on = !!granted;
    for (const slot of (granted && granted[m.day]) || []) if (!m.paid.includes(slot)) m.paid.push(slot);
    this.draw();
  },
  draw() {
    const m = this.today(), button = document.getElementById("map-missions");
    button.hidden = !m.on;
    button.textContent = m.paid.length === 3 ? "Missions ✓" : "Missions · " + m.paid.length + " of 3";
    document.getElementById("missions-list").innerHTML = missionsFor(m.day).map(([, goal, text], slot) => {
      const done = m.paid.includes(slot), at = done ? goal : m.progress[slot];
      return '<div class="mission' + (done ? " done" : "") + '"><div><b>' + text + "</b><i><u style=\"width:" + Math.round(100 * at / goal) + '%"></u></i>' +
        "<small>" + (done ? "Done" : at.toLocaleString() + " of " + goal.toLocaleString()) + '</small></div><span class="mission-coins">+' + MISSION_COINS[slot] + "</span></div>";
    }).join("");
  },
  open() {
    this.draw();
    const left = Math.max(1, Math.ceil((86400000 - Date.now() % 86400000) / 3600000));
    document.getElementById("missions-sub").textContent = "Coins are added on their own. New missions in " + left + (left === 1 ? " hour." : " hours.");
    document.getElementById("missions-scrim").classList.add("open");
  },
};
window.Missions = Missions;
document.getElementById("map-missions").addEventListener("click", () => Missions.open());
Missions.draw();
