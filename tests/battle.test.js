// Run with: node --test tests/battle.test.js
// Plays the battle mode in Chromium (needs Playwright) against a pretend server.
const test = require('node:test');
const assert = require('node:assert');
const { chromium } = require('playwright');
const { Server, phone } = require('./browser.js');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(() => browser.close());

/* `begin` skips the countdown and freezes the computer, so each test moves one thing at a time. */
const HELPERS = `
  var LINE3 = PIECES.find(p => p.name === 'd3h'), DOT = { name: 'dot', cells: [[0, 0]], w: 5 };
  var give = (...shapes) => { tray = [0, 1, 2].map(i => shapes[i] ? { id: ++pieceId, shape: shapes[i], color: '#35d5bf' } : null); render(); };
  var begin = (id = 'easy') => { Battle.start(id); go(); };
  var go = () => { clearInterval(Battle.ticker); const m = Battle.match; m.phase = 'play'; busy = false; m.foe.next = Infinity; };
  var fillRow = r => { for (let c = 0; c < 7; c++) grid[r][c] = '#fff'; };
  var stones = g => g.flat().filter(v => v === STONE_COLOR).length;
  var clearOne = () => { fillRow(7); grid[0][0] = '#fff'; give(DOT, LINE3, LINE3); placePiece(tray[0], 7, 7); finishClear(); };
`;
function play(name, body) {
  test(name, { concurrency: true }, async () => {
    const server = new Server(); server.bonusClaimed = true;
    const device = await phone(browser, { server });
    try {
      const page = await device.open();
      await page.evaluate(HELPERS);
      await body(page, device);
      assert.deepStrictEqual(device.errors, []);
    } finally { await device.close(); }
  });
}

play('more lines, longer combos and longer rounds throw more stones', async page => {
  const r = await page.evaluate(`[battleAttack(0, 0, false, 0), battleAttack(1, 1, false, 0), battleAttack(2, 1, false, 0),
    battleAttack(1, 5, false, 0), battleAttack(1, 1, true, 0), battleAttack(1, 1, false, 120000)]`);
  assert.deepStrictEqual(r, [0, 2, 5, 4, 12, 4]);
});

play('stones only use empty cells and never complete a line', async page => {
  assert.ok(await page.evaluate(`(() => {
    for (let k = 0; k < 300; k++) {
      const random = mulberry32(k), rows = Array.from({ length: 8 }, () => Math.floor(random() * 255) & Math.floor(random() * 256));
      if (rows.reduce((a, b) => a & b)) continue;
      const next = rows.slice();
      for (const [r, c] of battleStoneCells(rows, 40, random)) { if (next[r] >> c & 1) return false; next[r] |= 1 << c; }
      if (next.includes(255) || next.reduce((a, b) => a & b)) return false;
    }
    return true;
  })()`));
});

play('clearing a line sends stones, and the computer gets them when it does not clear', async page => {
  const r = await page.evaluate(`begin(); clearOne();
    const sent = battleWaiting(Battle.match.foe.incoming); Battle.match.foe.hand = [LINE3, LINE3, LINE3]; Battle.foeMove(); const early = stones(Battle.match.foe.grid);
    Battle.match.clock += BATTLE_ARM_MS; Battle.foeMove(); [sent, early, stones(Battle.match.foe.grid)]`);
  assert.deepStrictEqual(r, [2, 0, 2]);
});

play('a clear blocks waiting stones before anything is sent back', async page => {
  const r = await page.evaluate(`begin(); Battle.match.incoming.push({ n: 5, at: -9999 }); clearOne();
    const m = Battle.match; [battleWaiting(m.incoming), battleWaiting(m.foe.incoming), m.blocked, stones(grid)]`);
  assert.deepStrictEqual(r, [3, 0, 2, 0]);
});

play('stones give time to answer, land at most eight at once, and do not wait forever', async page => {
  const r = await page.evaluate(`begin(); const m = Battle.match; give(LINE3, LINE3, LINE3); m.incoming.push({ n: 11, at: m.clock });
    placePiece(tray[0], 0, 0); const early = stones(grid);
    m.clock += BATTLE_ARM_MS; const at = [...Array(64).keys()].find(i => canPlace(LINE3, i >> 3, i & 7));
    placePiece(tray[1], at >> 3, at & 7); const landed = stones(grid);
    m.clock += BATTLE_FORCE_MS; Battle.play(m, 0); [early, landed, stones(grid), m.incoming.length]`);
  assert.deepStrictEqual(r, [0, 8, 11, 0]);
});

play('both players are offered the same pieces', async page => {
  assert.ok(await page.evaluate(`begin(); JSON.stringify(tray.map(p => p.shape.name)) === JSON.stringify(Battle.match.foe.hand.map(s => s.name))`));
});

play('no piece fits: the round is lost, and two rounds lose the battle', async page => {
  await page.evaluate(`begin(); window.jam = () => { for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) grid[r][c] = (r + c) % 2 ? '#fff' : null;
    give(LINE3); Battle.afterTurn(); }; jam()`);
  assert.deepStrictEqual(await page.evaluate('[Battle.match.wins, Battle.match.phase, busy]'), [[0, 1], 'over', true]);
  await page.evaluate('Battle.nextRound(); go(); jam(); Battle.result()');
  assert.strictEqual(await page.textContent('#end-title'), 'The computer won');
  assert.strictEqual(await page.evaluate('handleNativeBack()'), true);
  assert.deepStrictEqual(await page.evaluate('[document.body.classList.contains("on-map"), Battle.match, Battle.ticker]'), [true, null, null]);
});

play('a win is remembered for its level, and battles pay no coins and save no game', async (page, d) => {
  const before = d.server.log.filter(r => r.path.startsWith('/economy')).length;
  await page.evaluate('var had = coins; begin("hard"); clearOne(); Battle.roundOver(true); Battle.nextRound(); go(); Battle.roundOver(true); Battle.result()');
  assert.strictEqual(await page.textContent('#end-title'), 'You won the battle!');
  assert.deepStrictEqual(await page.evaluate('[coins - had, P.session, loadSave().battle.wins]'), [0, null, { hard: 1 }]);
  await page.click('#end-buttons :text("Play again")');
  assert.deepStrictEqual(await page.evaluate('[!!Battle.match, document.getElementById("end-scrim").classList.contains("open")]'), [true, false]);
  await page.evaluate('go(); Battle.roundOver(true); Battle.nextRound(); go(); Battle.roundOver(true); Battle.result()');
  assert.strictEqual(await page.evaluate('loadSave().battle.wins.hard'), 2);
  await page.click('#end-buttons :text("Change level")');
  assert.match(await page.textContent('#intro-objs'), /Hard2 win/);
  assert.strictEqual(d.server.log.filter(r => r.path.startsWith('/economy')).length, before);
});

play('the pause menu stops the battle, and "Start over" begins a new one', async page => {
  await page.evaluate('Battle.start("easy")');
  await page.waitForFunction('Battle.match.phase === "play"');
  await page.click('#focus-pause');
  const at = await page.evaluate('Battle.match.clock');
  await page.waitForTimeout(500);
  assert.strictEqual(await page.evaluate('Battle.match.clock'), at);
  await page.evaluate('Battle.match.wins = [1, 1]');
  await page.click('#focus-restart'); await page.click('#focus-restart');
  assert.deepStrictEqual(await page.evaluate('[Battle.match.wins, Battle.match.phase]'), [[0, 0], 'count']);
});

play('going home in the middle of a clear leaves cleanly, and other modes still work', async page => {
  await page.evaluate(`begin(); fillRow(7); give(DOT, LINE3, LINE3); placePiece(tray[0], 7, 7); openMap()`);
  assert.deepStrictEqual(await page.evaluate('[Battle.match, busy]'), [null, false]);
  await page.evaluate('startClassic()');
  assert.strictEqual(await page.textContent('#mode-title'), 'Classic');
  assert.ok(await page.isVisible('#classic-score'));
  await page.evaluate('openMap(); startRelax()');
  assert.ok(await page.isVisible('#hold'));
});

play('a piece can be dragged onto the board in a battle', async page => {
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  await page.click('#map-battle');
  await page.click('#intro-buttons .primary');
  await page.waitForFunction('Battle.match.phase === "play"');
  const from = await page.locator('.tray-slot').first().boundingBox(), to = await page.locator('#board').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  assert.ok(await page.evaluate('!tray[0] && grid.flat().some(Boolean)'));
});

play('messages stay clear of the names, the small board and the combo, and no Rotate or Hold hint appears', async page => {
  const r = await page.evaluate(`begin(); combo = 3; comboChances = 1; give(LINE3, LINE3, LINE3); placePiece(tray[0], 0, 0);
    const box = el => el.getBoundingClientRect(), message = box(toastEl);
    const shown = [toastEl.textContent, message.top >= box(boardEl).bottom, message.bottom <= box(trayEl).top];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) grid[r][c] = (r + c) % 2 ? '#fff' : null;
    grid[4][0] = grid[5][0] = grid[6][0] = null; give(LINE3); render();
    shown.concat(trayHasMove(), hasPlayableRecovery(), /need-/.test(document.body.className))`);
  assert.deepStrictEqual(r, ['Combo over at 3', true, true, false, false, false]);
});

play('whole battles play to the end without getting stuck', async page => {
  const ends = await page.evaluate(`(() => {
    const ends = [];
    for (let k = 0; k < 12; k++) {
      const id = Object.keys(BATTLE_LEVELS)[k % 3];
      Battle.start(id);
      clearInterval(Battle.ticker);
      const m = Battle.match;
      let mine = 0;
      for (let i = 0; i < 40000 && !document.getElementById('end-scrim').classList.contains('open'); i++) {
        Battle.last = performance.now() - 100;
        Battle.tick();
        if (m.phase === 'play' && !busy && (mine += 100) >= 2500) {
          mine = 0;
          const move = battlePlan(boardRows(), tray.map(p => p && p.shape), BATTLE_LEVELS.medium, Math.random);
          if (!move) return ['stuck', id, m.phase, busy];
          placePiece(tray[move.slot], move.r, move.c);
          finishClear();
        }
      }
      ends.push(Math.max(...m.wins));
      document.getElementById('end-scrim').classList.remove('open');
      openMap();
    }
    return ends;
  })()`);
  assert.deepStrictEqual(ends, Array(12).fill(2));
});
