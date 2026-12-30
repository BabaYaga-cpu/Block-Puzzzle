/* GridShift account — keep a game with Google.
   The app gives an ID token (GoogleSignInPlugin.java), the server checks it.
   Hidden unless this is the Android app and build-config.js has a client ID. */
(function () {
  'use strict';
  var clientId = (window.GRIDSHIFT_CONFIG && window.GRIDSHIFT_CONFIG.googleClientId) || '';
  var linked = false, working = false;

  function plugin() {
    var cap = window.Capacitor;
    return clientId && cap && cap.Plugins && cap.Plugins.GoogleSignIn;
  }
  var row = document.createElement('div');
  row.className = 'set-row';
  row.id = 'set-account-row';
  row.innerHTML = '<span class="set-icon" style="--c:#5ca9ff"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/></svg></span><div class="set-text"><div class="set-name">Your account</div><div class="set-sub" id="account-note"></div></div>' +
    '<button class="modal-btn secondary" id="account-google">Sign in with Google</button>';
  document.getElementById('set-restore-row').before(row);
  var note = row.querySelector('#account-note'), button = row.querySelector('#account-google');

  function draw() {
    row.style.display = plugin() ? '' : 'none';
    note.textContent = linked ? 'Saved with Google. Sign in on a new phone to get your game back.'
      : 'Keep your progress and purchases if you change phone';
    button.hidden = linked;
    button.disabled = working;
    button.textContent = working ? 'Please wait\u2026' : 'Sign in with Google';
  }
  async function refresh() {
    draw();
    if (!plugin() || !NET.online) return;
    try {
      var res = await netFetch('/save');
      if (res.ok) linked = ((await res.json()).linked || []).indexOf('google') >= 0;
    } catch (e) { /* shown again next time */ }
    draw();
  }
  function call(path, access, options) {
    return netRequest(path, Object.assign({
      headers: Object.assign({ 'Content-Type': 'application/json' }, access ? { Authorization: 'Bearer ' + access } : {})
    }, options));
  }
  function post(path, access, body) { return call(path, access, { method: 'POST', body: JSON.stringify(body) }); }

  async function signIn() {
    if (working || !plugin()) return;
    if (!NET.online) { toast('Connect to the internet to sign in'); return; }
    working = true; draw();
    try {
      var idToken = (await plugin().signIn({ clientId: clientId })).idToken;
      var res = await netFetch('/auth/link', { method: 'POST', body: JSON.stringify({ provider: 'google', credential: idToken }) });
      if (res.ok) { linked = true; toast('Your game is saved with Google'); return; }
      var error = (await res.json().catch(function () { return {}; })).error;
      if (res.status === 409 && error === 'identity_in_use') await offerSwitch(idToken);
      else if (res.status === 409) toast('This game is already saved with another Google account');
      else toast(error === 'provider_not_configured' ? 'Google sign-in is not switched on yet' : 'Google sign-in did not work \u2014 try again');
    } catch (e) {
      if (!e || e.code !== 'CANCELLED') toast('Google sign-in did not work \u2014 try again');
    } finally { working = false; draw(); }
  }

  /* That Google account already has a game. Show both; nothing changes until the player picks. */
  async function offerSwitch(idToken) {
    var res = await post('/auth/external', '', { provider: 'google', idToken: idToken });
    if (!res.ok) throw new Error('external');
    var pair = await res.json();
    var saveRes = await call('/save', pair.accessToken);
    if (!saveRes.ok) throw new Error('save');
    var other = await saveRes.json();
    var game = function (level, amount) { return 'Level ' + (level || 1) + ' \u00b7 ' + Number(amount || 0).toLocaleString() + ' coins'; };
    var dialog = document.createElement('dialog');
    dialog.className = 'modal product-dialog';
    dialog.id = 'account-dialog';
    dialog.innerHTML = '<div class="modal-head"><h2>You already have a game</h2></div>' +
      '<p class="modal-sub">This Google account has another GridShift game. They can\u2019t be joined, so choose one for this phone.</p>' +
      '<div class="stat-row"><span class="k">With Google</span><span class="v" id="account-other"></span></div>' +
      '<div class="stat-row"><span class="k">On this phone</span><span class="v" id="account-this"></span></div>' +
      '<p class="modal-sub" id="account-warning">Switching removes this phone\u2019s game from this phone.</p>' +
      '<div class="modal-btn-row"><button class="modal-btn secondary" id="account-keep">Keep this one</button>' +
      '<button class="modal-btn primary" id="account-switch">Use Google game</button></div>';
    dialog.querySelector('#account-other').textContent = game(other.currentLevel, other.coins);
    dialog.querySelector('#account-this').textContent = game(P.currentLevel, coins);
    document.body.appendChild(dialog);
    dialog.addEventListener('close', function () { dialog.remove(); });
    dialog.querySelector('#account-keep').onclick = function () { dialog.close(); };
    dialog.querySelector('#account-switch').onclick = async function (e) {
      e.currentTarget.disabled = true;
      try { await switchTo(pair); }
      catch (err) { dialog.close(); toast('Could not switch \u2014 your game is unchanged'); }
    };
    dialog.showModal();
  }

  async function switchTo(pair) {
    netReportEarnings();                       // everything earned here belongs to the old game
    await netDrainQueue();
    if (NET.queue.length || !NET.online) throw new Error('queue');
    var key = idemKey() + idemKey() + idemKey();
    var res = await post('/auth/device', pair.accessToken, { deviceKey: key });   // so this phone stays signed in
    if (!res.ok) throw new Error('device');
    restoringBackup = true;                    // the running game must not write over the new save
    clearTimeout(idbTimer);
    var fresh = defaultSave();
    fresh.settings = P.settings; fresh.touch = P.touch;
    localStorage.setItem(SAVE_KEY, JSON.stringify(fresh));
    localStorage.setItem('bp_device_key', key);
    localStorage.setItem('bp_refresh', pair.refreshToken);
    ['bp_net_queue', 'bp_pending_ref', 'bp_name_prompted'].forEach(function (k) { localStorage.removeItem(k); });
    idbBackup(JSON.stringify(fresh));
    setTimeout(function () { location.reload(); }, 200);
  }

  button.addEventListener('click', signIn);
  window.bpAccountRefresh = refresh;
  draw();
})();
