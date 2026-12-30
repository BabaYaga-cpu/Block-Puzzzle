// Two phones play each other through the real game server, on this computer.
// Start the server of block-puzzle-backend with Battle__Enabled=true (see its
// docs/ONLINE-BATTLES.md), then run:
//   API_BASE=http://127.0.0.1:8080 node --test tests/online.test.js
const test = require('node:test');
const assert = require('node:assert');
const { chromium } = require('playwright');
const { phone } = require('./browser.js');

const API = process.env.API_BASE;
if (API && !['127.0.0.1', 'localhost'].includes(new URL(API).hostname)) throw new Error('API_BASE must be a server on this computer');
const online = { skip: API ? false : 'needs API_BASE, a server on this computer' };

let browser;
test.before(async () => { if (API) browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks'] }); });   // lets the page reach this computer
test.after(() => browser && browser.close());

async function open(name) {
  const device = await phone(browser, { storage: { bp_api_base: API } });
  const page = await device.open({ ready: false });
  await page.waitForFunction('NET.online && !NET.booting && !NET.queue.length');
  await page.evaluate(async name => {
    const named = await netFetch('/profile/name', { method: 'POST', body: JSON.stringify({ name }) });
    if (!named.ok) throw new Error('name ' + named.status);
    document.querySelectorAll('.scrim.open').forEach(el => el.classList.remove('open'));
    P.battle = { online: true }; Battle.open();
    window.auto = () => {                       // plays by itself, through the same code as a finger
      if (!Battle.match || Battle.match.phase !== 'play' || busy || BattleNet.state !== 'match') return false;
      const move = battlePlan(boardRows(), tray.map(p => p && p.shape), BATTLE_LEVELS.medium, Math.random);
      if (!move) return false;
      placePiece(tray[move.slot], move.r, move.c);
      return true;
    };
  }, name);
  device.name = name;
  return device;
}
/* waits until both boards on both phones are the same */
async function same(a, b) {
  const picture = d => d.page.evaluate(`[grid, Battle.match.foe.grid].map(g => g.flat().map(c => c === STONE_COLOR ? 's' : c ? '#' : '.').join(''))`);
  let pa, pb;
  for (let i = 0; i < 40; i++) {
    [pa, pb] = await Promise.all([picture(a), picture(b)]);
    if (pa[0] === pb[1] && pa[1] === pb[0]) return;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.deepStrictEqual(pa, [pb[1], pb[0]]);
}
const playing = d => d.page.waitForFunction('Battle.match && Battle.match.phase === "play" && !busy && tray.some(Boolean)', null, { timeout: 15000 });
async function friends(a, b) {
  await a.page.click('text=Make a code for a friend');
  await a.page.waitForSelector('#bt-my-code');
  await b.page.fill('#bt-code', (await a.page.textContent('#bt-my-code')).toLowerCase());
  await b.page.click('#bt-join');
  await Promise.all([playing(a), playing(b)]);
}
function pair(name, body) {
  test(name, online, async () => {
    const tag = Math.random().toString(36).slice(2, 7), [a, b] = await Promise.all([open('Ann ' + tag), open('Ben ' + tag)]);
    try { await body(a, b); assert.deepStrictEqual([...a.errors, ...b.errors], []); }
    finally { await Promise.all([a.close(), b.close()]); }
  });
}

pair('two strangers find each other, play a whole battle and a rematch', async (a, b) => {
  await a.page.click('text=Find opponent');
  await a.page.waitForSelector('text=Looking for an opponent');
  await b.page.click('text=Find opponent');
  await Promise.all([playing(a), playing(b)]);
  assert.strictEqual(await a.page.textContent('#bt-foe-name'), b.name);
  assert.deepStrictEqual(await a.page.evaluate('tray.map(p => p.shape.name)'), await b.page.evaluate('tray.map(p => p.shape.name)'));
  for (let i = 0; i < 5; i++) { await Promise.all([a.page.evaluate('auto()'), b.page.evaluate('auto()')]); await a.page.waitForTimeout(600); }
  await same(a, b);
  // Ann plays on and Ben stops for longer and longer, so rounds end
  const play = (d, ms) => d.page.evaluate(ms => { window.timer = setInterval(auto, ms); }, ms);
  await Promise.all([play(a, 420), play(b, 2500)]);
  await Promise.all([a, b].map(d => d.page.waitForFunction('Battle.match.phase === "done"', null, { timeout: 240000 })));
  await Promise.all([a, b].map(d => d.page.evaluate('clearInterval(timer)')));
  const wins = await Promise.all([a, b].map(d => d.page.evaluate('Battle.match.wins')));
  assert.deepStrictEqual(wins[0], [wins[1][1], wins[1][0]]);
  assert.strictEqual(Math.max(...wins[0]), 2);
  const winner = wins[0][0] === 2 ? a : b, loser = winner === a ? b : a;
  assert.strictEqual(await winner.page.textContent('#end-title'), 'You won the battle!');
  assert.strictEqual(await loser.page.textContent('#end-title'), winner.name + ' won');
  assert.deepStrictEqual(await Promise.all([winner, loser].map(d => d.page.evaluate('P.battle.wins.online || 0'))), [1, 0]);
  await a.page.click('#bt-again');
  await b.page.waitForSelector('text=wants to play again');
  await b.page.click('#bt-again');
  await Promise.all([playing(a), playing(b)]);
  assert.deepStrictEqual(await a.page.evaluate('Battle.match.wins'), [0, 0]);
});

pair('a friend joins with a code, a lost connection comes back, and leaving gives the battle away', async (a, b) => {
  await friends(a, b);
  await a.page.evaluate('auto()');
  await same(a, b);
  await a.page.evaluate('BattleNet.socket.close()');
  await b.page.waitForSelector('#bt-foe-coming:has-text("reconnecting")');
  await playing(a);
  await b.page.waitForFunction('!Battle.match.foe.away');
  await a.page.waitForTimeout(500);
  assert.ok(await a.page.evaluate('auto()'));
  await same(a, b);
  // Back opens the pause menu instead of giving the battle away; Home leaves
  assert.strictEqual(await a.page.evaluate('handleNativeBack()'), true);
  assert.ok(await a.page.isVisible('#settings-scrim.open'));
  await a.page.click('#focus-home');
  await a.page.waitForSelector('#bt-leave');
  if (process.env.SHOTS) await a.page.screenshot({ path: process.env.SHOTS + '/leave.png' });
  assert.strictEqual(await a.page.evaluate('handleNativeBack()'), true);          // Back means stay
  assert.deepStrictEqual(await a.page.evaluate('[document.getElementById("bt-leave"), BattleNet.state]'), [null, 'match']);
  await a.page.evaluate('goHome()');
  await a.page.click('text=Keep playing');
  assert.ok(await a.page.evaluate('auto()'));
  await same(a, b);
  await a.page.evaluate('goHome()');
  await a.page.click('#bt-leave >> text="Leave"');
  await b.page.waitForSelector('#end-scrim.open');
  assert.strictEqual(await b.page.textContent('#end-title'), 'You won the battle!');
  assert.match(await b.page.textContent('#bt-note'), /has gone|left the battle/);
  assert.strictEqual(await b.page.locator('#bt-again').count(), 0);
  assert.deepStrictEqual(await a.page.evaluate('[Battle.match, BattleNet.state, BattleNet.socket]'), [null, 'off', null]);
});

pair('too long without a connection counts as a loss, on both phones', async (a, b) => {
  await friends(a, b);
  await a.page.evaluate('goHome(); window.realConnect = BattleNet.connect; BattleNet.connect = async function () { this.closed(this.socket); }; BattleNet.socket.close()');
  await b.page.waitForSelector('#end-scrim.open', { timeout: 30000 });
  assert.match(await b.page.textContent('#bt-note'), /lost the connection/);
  await a.page.evaluate('BattleNet.connect = realConnect');                         // back in time to ask, too late to play
  await a.page.waitForSelector('#end-scrim.open', { timeout: 15000 });
  if (process.env.SHOTS) await a.page.screenshot({ path: process.env.SHOTS + '/lost.png' });
  assert.strictEqual(await a.page.textContent('#end-title'), 'You lost the battle');
  assert.match(await a.page.textContent('#bt-note'), /counts as a loss/);
  assert.strictEqual(await a.page.locator('#bt-leave').count(), 0);
  // the winner's line dropping afterwards must not change the result
  await b.page.evaluate('BattleNet.socket && BattleNet.socket.close()');
  await b.page.waitForTimeout(1500);
  assert.strictEqual(await b.page.textContent('#end-title'), 'You won the battle!');
});

pair('a phone that is out of step gets the real board', async (a, b) => {
  await friends(a, b);
  await a.page.evaluate(`grid[0][0] = '#fff'; render(); BattleNet.send({ t: 'place', n: BattleNet.moves, slot: 0, r: 7, c: 7, colour: 0 })`);
  await a.page.waitForFunction('!grid[0][0] || tray.filter(Boolean).length < 3');
  await a.page.evaluate('auto()');
  await same(a, b);
});

pair('a wrong code, an expired sign-in and giving up waiting', async (a, b) => {
  await a.page.fill('#bt-code', 'ZZZZZ');
  await a.page.click('#bt-join');
  await a.page.waitForFunction(`toastEl.textContent.startsWith("That code doesn't work")`);
  await a.page.evaluate('NET.access = "expired"');
  await a.page.click('text=Find opponent');
  await a.page.waitForSelector('text=Looking for an opponent');
  await a.page.click('#intro-scrim .close');
  await a.page.waitForFunction('BattleNet.state === "off"');
  await b.page.click('text=Find opponent');
  await b.page.waitForSelector('text=Looking for an opponent');
  await b.page.waitForTimeout(700);
  assert.strictEqual(await b.page.evaluate('BattleNet.state'), 'waiting');
  await b.page.click('text=Play the computer');
  assert.deepStrictEqual(await b.page.evaluate('[!!Battle.match.online, BattleNet.state]'), [false, 'off']);
});
