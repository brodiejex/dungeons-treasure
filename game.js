// Dungeon's Treasure — screens for playing on one device or online.
// The rules live in rules.js, the computer players in bots.js and the
// connections in online.js; this file draws the game and reacts to clicks.
//
// Modes:
//   local  — everyone shares this device
//   host   — this browser runs the real game and sends each player their view
//   client — this browser shows the view the host sends and sends back moves
//   screen — a display-only tab for a 📺 Remote player in a local game
//
// 📺 Remote players can only watch (for example over a video call). They see
// their cards numbered 1, 2, 3… and say a number; whoever runs the game
// clicks that number on face-down cards, so nobody else sees the hand.
// Players have seat numbers too, so "Goblin Scout on 3, guessing Wizard"
// is easy to say. (Numbers, not letters: B/D/E/P sound alike over a call.)

(function () {
  'use strict';

  const app = document.getElementById('app');
  const overlay = document.getElementById('overlay');
  const rulesLayer = document.getElementById('rules-layer');
  const BOT_DELAY = 1500; // long enough to read what the computer did
  const slotNumber = (k) => String(k + 1);
  const seatNumber = (i) => String(i + 1);

  // Finished card images (frame, name, value and text are part of the picture).
  // A card type left out of this list falls back to its emoji design.
  const CARD_ART = {
    changeling: 'art/cards/changeling.webp',
    goblin: 'art/cards/goblin.webp',
    cleric: 'art/cards/cleric.webp',
    barbarian: 'art/cards/barbarian.webp',
    rogue: 'art/cards/rogue.webp',
    wizard: 'art/cards/wizard.webp',
    artificer: 'art/cards/artificer.webp',
    paladin: 'art/cards/paladin.webp',
    mimic: 'art/cards/mimic.webp',
    dragon: 'art/cards/dragon.webp',
  };
  const BACK_ART = 'art/cards/back.webp';
  // Load them all up front so a card never appears blank mid-game.
  [...Object.values(CARD_ART), BACK_ART].forEach((src) => { new Image().src = src; });

  const BOT_NAMES = ['Grimbold', 'Elowen', 'Thrak', 'Seraphine', 'Pip', 'Morwen', 'Bramble'];

  let mode = 'local';
  let game = null;    // local/host: the real game state; client/screen: this player's view of it
  let ui = {};        // what this screen is showing
  let botTimer = null;
  let teaching = true;
  let numberKeys = null; // number keys while entering a remote player's choice: { '2': fn, … }

  // Online only
  let net = null;     // connection from online.js
  let me = null;      // this device's seat number (also the seat a screen tab shows)
  let roomCode = '';
  let lobby = [];     // host: seats with connections; client: public seat list from the host
  let lastJoin = null;

  // Same-computer tabs talk to each other over this channel.
  const screenChannel = 'BroadcastChannel' in window ? new BroadcastChannel('dungeonstreasure-screens') : null;

  // ---------- Small helpers ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = (i) => esc(game.players[i].name);
  const isHost = () => mode === 'host';
  const stopTimers = () => clearTimeout(botTimer);
  const label = (cardOrType) => esc(TH.cardLabel(cardOrType));
  const coinWord = (n) => `${n} coin${n === 1 ? '' : 's'}`;

  // Is seat i a 📺 Remote player whose choices are entered on this device?
  function isRelay(i) {
    if (mode === 'local') return !!(ui.relay && ui.relay[i]);
    if (mode === 'host') return !!(lobby[i] && lobby[i].relay);
    return false;
  }
  const relaySeats = () => (game ? game.players.map((p) => p.id).filter(isRelay) : []);
  // People physically using this device (local mode).
  const humans = () => game.players.filter((p) => !p.isBot && !isRelay(p.id)).map((p) => p.id);
  const multiHuman = () => humans().length > 1;
  // Is this device only showing a remote player's cards?
  const isDisplay = () => mode === 'screen' || (mode === 'client' && ui.relayed);

  // Whose move the game is waiting for right now.
  function actingPlayer() {
    if (game.phase === 'turn') return game.turn;
    if (game.phase === 'artificer') return game.pending.player;
    return null;
  }

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ }
  }

  // Lets the host recognize this browser when it reconnects to a room.
  function deviceId() {
    let id = storageGet('treasure.deviceId');
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      storageSet('treasure.deviceId', id);
    }
    return id;
  }

  // Typing a number on the keyboard picks that button (all choices are one digit).
  document.addEventListener('keydown', (e) => {
    if (!numberKeys || e.target.tagName === 'INPUT' || !/^[0-9]$/.test(e.key)) return;
    const fn = numberKeys[e.key];
    if (!fn) return;
    e.preventDefault();
    fn();
  });

  function cardHtml(card, { extraClass = '', attrs = '', badge = '' } = {}) {
    const info = TH.CARDS[card.type];
    if (CARD_ART[card.type]) {
      return `<div class="card has-art t-${card.type} ${extraClass}" title="${esc(info.name)} (${info.value}): ${esc(info.text)}" ${attrs}>
        <img class="art-img" src="${esc(CARD_ART[card.type])}" alt="${esc(info.name)} (${info.value}): ${esc(info.text)}">
        ${badge ? `<div class="badge">${badge}</div>` : ''}
      </div>`;
    }
    return `<div class="card t-${card.type} ${extraClass}" ${attrs}>
      <div class="value">${info.value}</div>
      <div class="icon">${info.icon}</div>
      <div class="title">${esc(info.name)}</div>
      <div class="text">${esc(info.text)}</div>
      ${badge ? `<div class="badge">${badge}</div>` : ''}
    </div>`;
  }

  // Face-down card, optionally with a number for a remote player's choice.
  function backHtml({ number = '', attrs = '', extraClass = '' } = {}) {
    return `<div class="card has-art back ${extraClass}" ${attrs}>
      <img class="art-img" src="${BACK_ART}" alt="Face-down card">
      ${number ? `<div class="badge">${number}</div>` : ''}
    </div>`;
  }

  // A small card in a play area.
  function miniHtml(entry) {
    const info = TH.CARDS[entry.card.type];
    const how = { played: 'played', discarded: 'discarded by a Wizard', out: 'discarded when knocked out' }[entry.how];
    return `<span class="mini t-${entry.card.type} ${entry.how}" title="${esc(info.name)} (${info.value}): ${how}">
      <b>${info.value}</b>${info.icon}</span>`;
  }

  function showOverlay(html) {
    overlay.innerHTML = `<div class="panel">${html}</div>`;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() {
    numberKeys = null;
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
  }

  // Redraw the current screen for whichever mode we're in.
  function rerender() {
    if (mode === 'local') update();
    else if (isHost()) hostTick();
    else renderOnline();
  }

  // A player's move. Local and host apply it here; a client sends it to the host.
  function act(action) {
    ui.message = '';
    ui.choosing = null;
    ui.keeping = null;
    if (mode === 'client') return net.send({ t: 'action', action });
    try {
      if (action.type === 'nextRound') TH.nextRound(game);
      else TH.applyAction(game, action.player, action);
    } catch (e) {
      ui.message = e.message;
    }
    if (isHost()) return hostTick();
    // Sharing one device: hide this person's hand for the next person, unless
    // the play left them something to read first.
    queueNotices();
    const p = action.player;
    const readingFirst = ui.notices && ui.notices[0] && ui.notices[0].player === p;
    if (multiHuman() && humans().includes(p) && actingPlayer() !== p && !readingFirst) ui.viewer = null;
    update();
  }

  // ---------- Title screen ----------

  function endScreens() {
    if (screenChannel && mode === 'local' && game) screenChannel.postMessage({ t: 'screen-ended', seat: 'all' });
  }

  function renderTitle(note = '') {
    endScreens();
    leaveOnline();
    hideOverlay();
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo">💰 Dungeon's Treasure</h1>
        <p class="tagline">A quick card game of bluffing and deduction for rival hunters racing through a dragon's dungeon.
          Hold one card, draw one, play one. Be the last hunter standing to grab the treasure!</p>
        ${note ? `<p class="error">${esc(note)}</p>` : ''}
        <div class="menu">
          <button class="primary big" id="m-local">🎲 Play on this device</button>
          <button class="secondary big" id="m-host">🏰 Host an online game</button>
          <button class="secondary big" id="m-join">🚪 Join an online game</button>
        </div>
        <button class="link" data-rules>How to play</button>
        <a class="home-link" href="https://brodiegames.netlify.app/">🌙 Back to Game Night</a>
      </div>`;
    document.getElementById('m-local').addEventListener('click', () => renderSetup());
    document.getElementById('m-host').addEventListener('click', () => renderHostStart());
    document.getElementById('m-join').addEventListener('click', () => renderJoin());
    app.querySelector('[data-rules]').addEventListener('click', showRules);
  }

  // ---------- Local setup ----------

  function loadSeats() {
    try {
      const saved = JSON.parse(storageGet('treasure.seats'));
      if (Array.isArray(saved) && saved.length >= 2 && saved.length <= 6) return saved;
    } catch (e) { /* ignore */ }
    return [{ name: 'Player 1', isBot: false }, { name: 'Grimbold', isBot: true }, { name: 'Elowen', isBot: true }];
  }

  let seats = loadSeats();

  const SEAT_KINDS = {
    human: '🙂 Person',
    bot: '🤖 Computer',
    remote: '📺 Remote',
  };
  const seatKind = (s) => (s.isBot ? 'bot' : s.isRemote ? 'remote' : 'human');

  function renderSetup(error = '') {
    endScreens();
    stopTimers();
    hideOverlay();
    mode = 'local';
    game = null;
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">💰 Dungeon's Treasure</h1>
        <h2>Play on this device</h2>
        <div class="seats">
          ${seats.map((s, i) => `
            <div class="seat">
              <input data-name="${i}" value="${esc(s.name)}" maxlength="16" aria-label="Player ${i + 1} name">
              <button class="toggle ${seatKind(s)}" data-toggle="${i}" title="Click to change">${SEAT_KINDS[seatKind(s)]}</button>
              <button class="icon-btn" data-remove="${i}" ${seats.length <= 2 ? 'disabled' : ''} aria-label="Remove">✕</button>
            </div>`).join('')}
        </div>
        <div class="row">
          <button class="secondary" data-add="human" ${seats.length >= 6 ? 'disabled' : ''}>+ Person</button>
          <button class="secondary" data-add="bot" ${seats.length >= 6 ? 'disabled' : ''}>+ Computer</button>
        </div>
        <p class="small">2 to 6 hunters. First to ${coinsGoalText(seats.length)} wins.
          Click a player's type to switch it. <b>📺 Remote</b> players watch their own tab over a video call
          (like Google Meet) and tell you a number; you click it without seeing their cards.</p>
        <label class="check"><input type="checkbox" id="teaching" ${teaching ? 'checked' : ''}> Teaching mode (hints and explanations)</label>
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="start">Enter the Dungeon</button>
        <button class="link" id="back">← Back</button>
      </div>`;

    app.querySelectorAll('[data-name]').forEach((el) => el.addEventListener('input', () => { seats[+el.dataset.name].name = el.value; }));
    app.querySelectorAll('[data-toggle]').forEach((el) => el.addEventListener('click', () => {
      const s = seats[+el.dataset.toggle];
      const next = { human: 'bot', bot: 'remote', remote: 'human' }[seatKind(s)];
      s.isBot = next === 'bot';
      s.isRemote = next === 'remote';
      renderSetup();
    }));
    app.querySelectorAll('[data-remove]').forEach((el) => el.addEventListener('click', () => { seats.splice(+el.dataset.remove, 1); renderSetup(); }));
    app.querySelectorAll('[data-add]').forEach((el) => el.addEventListener('click', () => {
      const bot = el.dataset.add === 'bot';
      seats.push({ name: bot ? freeBotName(seats) : `Player ${seats.length + 1}`, isBot: bot });
      renderSetup();
    }));
    document.getElementById('teaching').addEventListener('change', (e) => { teaching = e.target.checked; });
    document.getElementById('start').addEventListener('click', startLocalGame);
    document.getElementById('back').addEventListener('click', () => renderTitle());
  }

  function coinsGoalText(n) {
    const goal = TH.COINS_TO_WIN[Math.max(2, Math.min(6, n))];
    return `${goal} 💰`;
  }

  function freeBotName(list) {
    const used = new Set(list.map((s) => s.name));
    return BOT_NAMES.find((n) => !used.has(n)) || 'Bot';
  }

  function startLocalGame() {
    seats.forEach((s, i) => { s.name = s.name.trim() || (s.isBot ? 'Bot' : `Player ${i + 1}`); });
    if (!seats.some((s) => !s.isBot)) return renderSetup('At least one person needs to play.');
    if (seats.some((s) => s.isRemote) && !screenChannel) return renderSetup('This browser cannot open remote player screens. Try Chrome.');
    storageSet('treasure.seats', JSON.stringify(seats));
    mode = 'local';
    game = TH.createGame({ players: seats, teaching });
    ui = { viewer: null, message: '', relay: seats.map((s) => !!s.isRemote) };
    ui.introPending = relaySeats().length > 0;
    if (humans().length === 1) ui.viewer = humans()[0];
    update();
  }

  // ---------- Local game loop: decide what to show next ----------

  function update() {
    stopTimers();
    hideOverlay();
    queueNotices();
    showLocal();
    sendScreens();
  }

  function showLocal() {
    if (ui.introPending) return renderScreenIntro();
    if (ui.notices && ui.notices.length) return renderNotice();
    if (game.phase === 'roundEnd') return renderRoundEnd();
    if (game.phase === 'gameOver') return renderGameOver();

    const p = actingPlayer();
    if (game.players[p].isBot) {
      renderTable();
      botTimer = setTimeout(() => { botMove(); update(); }, BOT_DELAY);
      return;
    }
    if (isRelay(p)) return renderTable(multiHuman());
    return needViewer(p, renderTable);
  }

  function botMove() {
    if (game.phase === 'artificer') TH.keepCards(game, game.pending.player, Bots.chooseKeep(game, game.pending.player));
    else if (game.phase === 'turn') TH.playCard(game, game.turn, Bots.choosePlay(game, game.turn));
  }

  // Makes sure the right person is holding the device before showing their hand.
  function needViewer(player, show, note = '') {
    if (ui.viewer === player) return show();
    renderTable(true);
    showOverlay(`
      <div class="pass">
        <div class="pass-icon">🔒</div>
        <h2>Pass the device to</h2>
        <div class="pass-name">${nameOf(player)}</div>
        ${note ? `<p>${note}</p>` : ''}
        <p>Everyone else, look away!</p>
        <button class="primary big" id="ready">I'm ${nameOf(player)}: show my cards</button>
      </div>`);
    document.getElementById('ready').addEventListener('click', () => {
      ui.viewer = player;
      update();
    });
  }

  // After a play, who needs to read something before the game moves on (local
  // mode). The round-end screen shows everything, so nothing is queued then.
  function queueNotices() {
    const ev = mode === 'local' && game ? game.lastEvent : null;
    if (!ev || ev.seq === ui.noticeSeq) return;
    ui.noticeSeq = ev.seq;
    ui.notices = [];
    const isPerson = (i) => humans().includes(i);
    const roundGoingOn = game.phase === 'turn' || game.phase === 'artificer';
    if (game.players[ev.actor].isBot) {
      // Everyone reads what the computer did. On a shared device its secrets
      // wait for a pass to the right person; alone, they're in the same pop-up.
      const shared = multiHuman();
      ui.notices.push({ kind: 'bot', ev, player: shared || !humans().length ? null : humans()[0] });
      if (shared && roundGoingOn && isPerson(ev.target)) {
        if (ev.compare) ui.notices.push({ player: ev.target, ev, kind: 'compare' });
        else if (ev.private[ev.target]) ui.notices.push({ player: ev.target, ev, kind: 'secret' });
      }
      return;
    }
    if (!roundGoingOn) return;
    if (ev.compare) {
      [ev.actor, ev.target].filter(isPerson).forEach((player) => ui.notices.push({ player, ev, kind: 'compare' }));
    } else if (ev.guess && multiHuman() && isPerson(ev.actor)) {
      ui.notices.push({ player: ev.actor, ev, kind: 'goblin' });
    } else if (ev.private[ev.actor] && isPerson(ev.actor)) {
      ui.notices.push({ player: ev.actor, ev, kind: 'secret' });
    }
  }

  function renderNotice() {
    const n = ui.notices[0];
    const shared = multiHuman();
    if (n.kind === 'bot') {
      renderTable(shared);
      numberKeys = null;
      return showBotNotice(n.ev, n.player, () => {
        ui.notices.shift();
        if (shared) ui.viewer = null;
        update();
      });
    }
    const show = () => {
      renderTable(shared);
      numberKeys = null; // nothing behind the message should react to the keyboard
      let body;
      if (n.kind === 'compare') {
        body = compareHtml(n.ev, n.player);
      } else if (n.kind === 'goblin') {
        const right = game.out[n.ev.target];
        body = `
          <div class="pass-icon">${right ? '🎯' : '❌'}</div>
          <h2>${right ? 'Right guess!' : 'Wrong guess!'}</h2>
          <p class="secret-text">${right
            ? `${nameOf(n.ev.target)} was holding ${label(n.ev.guess)} and is out of the round.`
            : `${nameOf(n.ev.target)} is not holding ${label(n.ev.guess)}.`}</p>`;
      } else {
        body = `
          <div class="pass-icon">🤫</div>
          <h2>${shared ? `Only ${nameOf(n.player)} should see this` : 'Just for you'}</h2>
          <p class="secret-text">${esc(n.ev.private[n.player])}</p>
          ${shared ? '<p class="small">You\'ll find it again under <b>What you know</b> on your next turn (if it\'s still true).</p>' : ''}`;
      }
      showOverlay(`<div class="pass">${body}<button class="primary big" id="got-it">Got it</button></div>`);
      document.getElementById('got-it').addEventListener('click', () => {
        ui.notices.shift();
        // If they're also next to play, they already have the device.
        if (shared && actingPlayer() !== n.player) ui.viewer = null;
        update();
      });
    };
    const note = n.kind === 'compare' && n.player === n.ev.target
      ? `🪓 ${nameOf(n.ev.actor)} played a Barbarian to compare cards with you.`
      : '';
    needViewer(n.player, show, note);
  }

  // What a computer player just did. Stays up until the player has read it.
  // `viewer` is who is reading (null when several people share the device), and
  // only that player's own secrets are shown.
  function showBotNotice(ev, viewer, done) {
    const out = ev.out || [];
    const youOut = viewer !== null && out.includes(viewer);
    const othersOut = out.filter((i) => i !== viewer);
    const compared = viewer !== null && ev.compare && ev.compare[viewer];
    const secret = viewer !== null && ev.private[viewer];
    showOverlay(`
      <div class="bot-notice">
        <h2>🤖 ${nameOf(ev.actor)} played ${label(ev.card)}</h2>
        ${youOut ? '<div class="out-banner">❌ You are out of this round!</div>' : ''}
        ${othersOut.map((i) => `<div class="out-banner other">❌ ${nameOf(i)} is out of this round!</div>`).join('')}
        ${compared ? '' : `<div class="showdown">${cardHtml(ev.card)}</div>`}
        <p class="secret-text">${esc(ev.text)}</p>
        ${compared ? compareHtml(ev, viewer) : secret ? `<p class="event-secret">🤫 Only you: ${esc(secret)}</p>` : ''}
        <button class="primary big" id="got-it">Got it</button>
      </div>`);
    const button = document.getElementById('got-it');
    button.addEventListener('click', done);
    button.focus();
  }

  // The Barbarian's secret comparison: both cards, for the two players involved.
  function compareHtml(ev, viewer) {
    const other = viewer === ev.actor ? ev.target : ev.actor;
    const mine = ev.compare[viewer];
    const theirs = ev.compare[other];
    const diff = TH.value(mine) - TH.value(theirs);
    const result = diff === 0 ? 'A tie: nobody is out.'
      : diff < 0 ? 'Your card is lower, so you are out of the round.'
      : `${nameOf(other)}'s card is lower, so they are out of the round.`;
    return `
      <div class="pass-icon">🪓</div>
      <h2>Compare cards</h2>
      <div class="showdown">
        <div class="played ${diff > 0 ? 'won' : diff < 0 ? 'knocked' : ''}">${cardHtml(mine)}<div class="by">Your card</div></div>
        <div class="played ${diff < 0 ? 'won' : diff > 0 ? 'knocked' : ''}">${cardHtml(theirs)}<div class="by">${nameOf(other)}'s card</div></div>
      </div>
      <p class="secret-text">${result}</p>`;
  }

  // ---------- Remote player screens in other tabs (local mode) ----------

  function screenUrl(seat) {
    return `${location.pathname}?screen=${seat}`;
  }
  function openScreen(seat) {
    window.open(screenUrl(seat), `dungeonstreasure-screen-${seat}`);
    setTimeout(sendScreens, 1500);
  }

  function sendScreens() {
    if (!screenChannel || mode !== 'local' || !game) return;
    relaySeats().forEach((i) => {
      screenChannel.postMessage({ t: 'screen', seat: i, view: TH.viewFor(game, i) });
    });
  }

  function renderScreenIntro() {
    renderTable(true);
    const remotes = relaySeats();
    showOverlay(`
      <h2>📺 Set up the remote player screen${remotes.length > 1 ? 's' : ''}</h2>
      <ol class="steps">
        <li>Click the button below. The screen opens in a <b>new tab</b>.</li>
        <li>Come back to <b>this</b> tab. This is where you play.</li>
        <li>In Google Meet, choose <b>Present → A tab</b> and pick the tab called
          <b>“Dungeon's Treasure — ${remotes.map(nameOf).join('” / “')}'s screen”</b>.</li>
        <li><b>Don't look</b> at that tab or Meet's preview of it, because it shows their cards!</li>
      </ol>
      <div class="row">
        ${remotes.map((i) => `<button class="secondary big" data-open-screen="${i}">📺 Open ${nameOf(i)}'s screen</button>`).join('')}
      </div>
      <button class="primary big" id="intro-done">Everyone's ready, begin!</button>
      <p class="small">You can reopen a screen anytime from the top of the table.</p>`);
    overlay.querySelectorAll('[data-open-screen]').forEach((el) => el.addEventListener('click', () => openScreen(+el.dataset.openScreen)));
    document.getElementById('intro-done').addEventListener('click', () => {
      ui.introPending = false;
      update();
    });
  }

  // A screen tab shows one remote player's cards and follows the main tab.
  function startScreen(seat) {
    mode = 'screen';
    me = seat;
    game = null;
    ui = { viewer: seat, message: '' };
    document.body.classList.add('display-mode');
    renderScreenWaiting("Waiting for the game… Keep the main Dungeon's Treasure tab open.");
    if (!screenChannel) return renderScreenWaiting('This browser cannot show remote player screens. Try Chrome.');
    screenChannel.postMessage({ t: 'hello' });
  }

  function renderScreenWaiting(text) {
    hideOverlay();
    app.innerHTML = `<div class="setup"><h1 class="logo small">💰 Dungeon's Treasure</h1><p>${esc(text)}</p></div>`;
  }

  if (screenChannel) {
    screenChannel.onmessage = (e) => {
      const msg = e.data || {};
      if (mode === 'local' && msg.t === 'hello') return sendScreens();
      if (mode !== 'screen' || (msg.seat !== me && msg.seat !== 'all')) return;
      if (msg.t === 'screen') {
        game = msg.view;
        document.title = `Dungeon's Treasure — ${game.players[me].name}'s screen`;
        renderOnline();
      } else if (msg.t === 'screen-ended') {
        game = null;
        renderScreenWaiting('The game has ended. Waiting for a new one…');
      }
    };
  }

  // ---------- Hosting online ----------

  function renderHostStart(error = '') {
    leaveOnline();
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">💰 Dungeon's Treasure</h1>
        <h2>Host an online game</h2>
        <p class="small">You'll get a room code to share. Keep this page open while you play: your device runs the game.</p>
        <input id="name" class="wide" maxlength="16" placeholder="Your name" value="${esc(storageGet('treasure.name') || '')}">
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="create">Create room</button>
        <button class="link" id="back">← Back</button>
      </div>`;
    document.getElementById('back').addEventListener('click', () => renderTitle());
    document.getElementById('create').addEventListener('click', () => {
      const name = document.getElementById('name').value.trim();
      if (!name) return renderHostStart('Enter your name first.');
      if (!Net.available()) return renderHostStart('Online play could not load. Check your internet connection and reload the page.');
      storageSet('treasure.name', name);
      startHosting(name);
    });
  }

  function startHosting(name) {
    mode = 'host';
    me = 0;
    game = null;
    roomCode = '';
    lobby = [{ name, isHost: true }];
    ui = { viewer: 0, message: '' };
    app.innerHTML = '<div class="setup"><h2>Opening a room…</h2></div>';
    net = Net.host({
      onReady: (code) => {
        roomCode = code;
        window.onbeforeunload = () => 'Leaving will end the online game for everyone.';
        hostTick();
      },
      onData: hostReceive,
      onDisconnect: (conn) => {
        const seat = lobby.find((s) => s.conn === conn);
        if (seat) { seat.conn = null; hostTick(); }
      },
      onError: (message) => {
        if (!roomCode) renderHostStart(message);
        else console.warn(message); // players already connected keep playing
      },
    });
  }

  function refuse(conn, message) {
    conn.send({ t: 'refused', message });
    setTimeout(() => conn.close(), 500);
  }

  // Give a seat to a new connection, shutting the old one if it's still hanging on.
  function takeSeat(seat, conn, clientId) {
    const old = seat.conn;
    seat.conn = conn;
    if (clientId) seat.clientId = clientId;
    if (old && old !== conn) {
      try { old.close(); } catch (e) { /* already gone */ }
    }
  }

  function hostReceive(conn, msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'join') {
      const name = String(msg.name || '').trim().slice(0, 16) || 'Hunter';
      const clientId = String(msg.clientId || '');
      const same = lobby.find((s) => s.name.toLowerCase() === name.toLowerCase());
      // A phone that drops out (screen lock, app switch, Wi-Fi blip) often
      // leaves its old connection looking open on the host for a long time,
      // so "still connected" can't be what blocks someone from coming back.
      const guestSeat = same && !same.isHost && !(same.isBot && !same.replaced);
      if (!game) {
        const sameDevice = guestSeat && clientId && same.clientId === clientId;
        const droppedOut = guestSeat && !(same.conn && same.conn.open);
        if (sameDevice || droppedOut) takeSeat(same, conn, clientId);
        else if (same) return refuse(conn, 'Someone in this room already has that name. Try another.');
        else if (lobby.length >= 6) return refuse(conn, 'This room is full (6 players).');
        else lobby.push({ name, conn, clientId });
      } else {
        // Mid-game, anyone who was playing can come back using the same name.
        if (!guestSeat) {
          return refuse(conn, 'This game has already started. Players who dropped out can rejoin with the same name.');
        }
        takeSeat(same, conn, clientId);
        if (same.replaced) {
          same.replaced = false;
          game.players[lobby.indexOf(same)].isBot = false;
        }
      }
      return hostTick();
    }

    if (msg.t === 'action' && game) {
      const seat = lobby.findIndex((s) => s.conn === conn);
      // Screen-only players' moves are entered by the host, not their device.
      if (seat < 0 || game.players[seat].isBot || lobby[seat].relay) return;
      try {
        TH.applyAction(game, seat, msg.action);
      } catch (e) {
        conn.send({ t: 'error', message: e.message });
      }
      hostTick();
    }
  }

  function publicLobby() {
    return lobby.map((s) => ({
      name: s.name,
      isHost: !!s.isHost,
      isBot: !!s.isBot,
      relay: !!s.relay,
      connected: !!s.isHost || !!s.isBot || !!s.replaced || !!(s.conn && s.conn.open),
    }));
  }

  function broadcast() {
    const pub = publicLobby();
    lobby.forEach((s, i) => {
      if (!s.conn || !s.conn.open) return;
      s.conn.send({ t: 'sync', code: roomCode, you: i, lobby: pub, teaching, relayed: !!s.relay, view: game ? TH.viewFor(game, i) : null });
    });
  }

  // After anything changes on the host: let computers move, send everyone their view, redraw.
  function hostTick() {
    stopTimers();
    if (game) {
      const p = actingPlayer();
      if (p !== null && game.players[p].isBot) {
        botTimer = setTimeout(() => { botMove(); hostTick(); }, BOT_DELAY);
      }
    }
    broadcast();
    renderOnline();
  }

  function startOnlineGame() {
    // Drop anyone who left the lobby before starting.
    lobby = lobby.filter((s) => s.isHost || s.isBot || (s.conn && s.conn.open));
    if (lobby.length < 2) return hostTick();
    game = TH.createGame({ players: lobby.map((s) => ({ name: s.name, isBot: !!s.isBot })), teaching });
    ui = { viewer: 0, message: '' };
    hostTick();
  }

  // ---------- Joining online ----------

  function renderJoin(error = '', code) {
    leaveOnline();
    const params = new URLSearchParams(location.search);
    const prefill = code || params.get('join') || '';
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">💰 Dungeon's Treasure</h1>
        <h2>Join an online game</h2>
        <input id="name" class="wide" maxlength="16" placeholder="Your name" value="${esc(storageGet('treasure.name') || '')}">
        <input id="code" class="wide code-input" maxlength="4" placeholder="Room code" value="${esc(prefill.toUpperCase())}" autocapitalize="characters">
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="join">Join</button>
        <button class="link" id="back">← Back</button>
      </div>`;
    document.getElementById('back').addEventListener('click', () => renderTitle());
    document.getElementById('join').addEventListener('click', () => {
      const name = document.getElementById('name').value.trim();
      const roomInput = document.getElementById('code').value.trim().toUpperCase();
      if (!name) return renderJoin('Enter your name first.', roomInput);
      if (!/^[A-Z]{4}$/.test(roomInput)) return renderJoin('Room codes are 4 letters.', roomInput);
      if (!Net.available()) return renderJoin('Online play could not load. Check your internet connection and reload the page.', roomInput);
      storageSet('treasure.name', name);
      connectToRoom(name, roomInput);
    });
  }

  function connectToRoom(name, code) {
    leaveOnline();
    mode = 'client';
    lastJoin = { name, code };
    roomCode = code;
    if (!ui || ui.room !== code) ui = { viewer: null, message: '', room: code };
    app.innerHTML = `<div class="setup"><h2>Joining room ${esc(code)}…</h2></div>`;
    const conn = Net.join(code, {
      onOpen: () => conn.send({ t: 'join', name, clientId: deviceId() }),
      onData: clientReceive,
      onClose: () => { if (net === conn) renderLost(); },
      onError: (message) => {
        if (net !== conn) return;
        if (!game) renderJoin(message, code);
        else renderLost(message);
      },
    });
    net = conn;
  }

  function clientReceive(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'sync') {
      roomCode = msg.code;
      me = msg.you;
      lobby = msg.lobby;
      teaching = msg.teaching;
      game = msg.view;
      ui.viewer = me;
      ui.relayed = !!msg.relayed;
      document.body.classList.toggle('display-mode', ui.relayed);
      return renderOnline();
    }
    if (msg.t === 'error') {
      ui.message = msg.message;
      return renderOnline();
    }
    if (msg.t === 'refused') return renderJoin(msg.message, roomCode);
    if (msg.t === 'kicked') return renderTitle('The host removed you from the room.');
    if (msg.t === 'ended') return renderTitle('The host ended the game.');
  }

  function renderLost(message = '') {
    stopTimers();
    showOverlay(`
      <h2>📡 Lost connection to the host</h2>
      <p>${esc(message || 'The connection dropped. You can try to rejoin; your seat is saved.')}</p>
      <div class="row">
        <button class="primary big" id="rejoin">Rejoin</button>
        <button class="secondary big" id="menu">Main menu</button>
      </div>`);
    document.getElementById('rejoin').addEventListener('click', () => connectToRoom(lastJoin.name, lastJoin.code));
    document.getElementById('menu').addEventListener('click', () => renderTitle());
  }

  // Close any online connection. The host tells everyone the game is over first.
  function leaveOnline() {
    stopTimers();
    window.onbeforeunload = null;
    document.body.classList.remove('display-mode');
    if (net) {
      const old = net;
      net = null;
      if (mode === 'host') {
        lobby.forEach((s) => { if (s.conn && s.conn.open) s.conn.send({ t: 'ended' }); });
        setTimeout(() => old.close(), 300);
      } else {
        old.close();
      }
    }
    mode = 'local';
    game = null;
    lobby = [];
    me = null;
  }

  // ---------- Online (and remote screen) views ----------

  function renderOnline() {
    hideOverlay();
    if (!game) return renderLobby();
    ui.viewer = me;
    if (game.phase === 'roundEnd') renderRoundEnd();
    else if (game.phase === 'gameOver') renderGameOver();
    else {
      renderTable();
      if (!isDisplay()) showCompareOnline();
    }
    if (!isDisplay()) showBotOnline();
  }

  // Online, each device steps through the computer's plays at its own pace,
  // oldest first. The game doesn't wait, so nobody holds up the other players.
  function showBotOnline() {
    if (ui.botSeen === undefined || ui.botSeen > game.seq) ui.botSeen = game.seq; // just arrived, or a new game
    const ev = game.log.find((e) => e.seq > ui.botSeen && game.players[e.actor].isBot);
    if (!ev) return;
    numberKeys = null;
    showBotNotice(ev, me, () => {
      ui.botSeen = ev.seq;
      renderOnline();
    });
  }

  // Online, a Barbarian comparison stays up until you've read it, even if the
  // game moves on behind it. Each device tracks what it has already seen.
  function showCompareOnline() {
    if (ui.compareSeen > game.seq) ui.compareSeen = 0; // a new game started
    const ev = game.log.slice().reverse().find((e) => e.compare && e.compare[me] && e.seq > (ui.compareSeen || 0) && !game.players[e.actor].isBot);
    if (!ev) return;
    showOverlay(`<div class="pass">${compareHtml(ev, me)}<button class="primary big" id="got-it">Got it</button></div>`);
    document.getElementById('got-it').addEventListener('click', () => {
      ui.compareSeen = ev.seq;
      renderOnline();
    });
  }

  function renderLobby() {
    const host = isHost();
    const list = host ? publicLobby() : lobby;
    const link = `${location.origin}${location.pathname}?join=${roomCode}`;
    const icon = (s) => (s.isHost ? '👑' : s.isBot ? '🤖' : !s.connected ? '📴' : s.relay ? '📺' : '🟢');
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">💰 Dungeon's Treasure</h1>
        <div class="room-code">Room code <b>${esc(roomCode)}</b></div>
        <p class="small">Others open the game, choose <b>Join an online game</b> and enter this code, or use this link:</p>
        <div class="seat">
          <input class="link-box" readonly value="${esc(link)}" aria-label="Invite link">
          <button class="secondary" id="copy">Copy</button>
        </div>
        <h3>Hunters (${list.length}/6)</h3>
        <div class="seats">
          ${list.map((s, i) => `
            <div class="seat lobby-seat">
              <span>${icon(s)} ${esc(s.name)}${i === me ? ' <i>(you)</i>' : ''}${!host && s.relay ? ' <i>(screen only)</i>' : ''}</span>
              ${host && i > 0 ? `
                <span>
                  ${s.isBot ? '' : `<button class="tiny inline" data-relay="${i}" title="Switch how this player plays">${s.relay ? '📺 Screen only' : '🙂 Own device'}</button>`}
                  <button class="icon-btn" data-remove="${i}" aria-label="Remove">✕</button>
                </span>` : ''}
            </div>`).join('')}
        </div>
        ${host ? `
          <p class="small"><b>📺 Screen only</b>: that device just shows the player's cards with numbers
            (for example, shared on a video call). They say a number and you click it here, without seeing their cards.</p>
          <div class="row"><button class="secondary" id="add-bot" ${list.length >= 6 ? 'disabled' : ''}>+ Computer</button></div>
          <label class="check"><input type="checkbox" id="teaching" ${teaching ? 'checked' : ''}> Teaching mode (hints and explanations)</label>
          <button class="primary big" id="start" ${list.length < 2 ? 'disabled' : ''}>Enter the Dungeon</button>
          ${list.length < 2 ? '<p class="small">Waiting for at least one more hunter…</p>' : `<p class="small">First to ${coinsGoalText(list.length)} wins.</p>`}`
        : `<p>Waiting for the host to begin…</p>`}
        ${ui.message ? `<p class="error">${esc(ui.message)}</p>` : ''}
        <button class="link" id="leave">Leave room</button>
      </div>`;

    document.getElementById('copy').addEventListener('click', (e) => {
      const selectIt = () => app.querySelector('.link-box').select();
      if (!navigator.clipboard) return selectIt();
      navigator.clipboard.writeText(link).then(() => { e.target.textContent = 'Copied!'; }, selectIt);
    });
    document.getElementById('leave').addEventListener('click', () => renderTitle());
    if (!host) return;
    app.querySelectorAll('[data-remove]').forEach((el) => el.addEventListener('click', () => {
      const seat = lobby[+el.dataset.remove];
      if (seat.conn && seat.conn.open) {
        seat.conn.send({ t: 'kicked' });
        const c = seat.conn;
        setTimeout(() => c.close(), 300);
      }
      lobby.splice(+el.dataset.remove, 1);
      hostTick();
    }));
    app.querySelectorAll('[data-relay]').forEach((el) => el.addEventListener('click', () => {
      const seat = lobby[+el.dataset.relay];
      seat.relay = !seat.relay;
      hostTick();
    }));
    document.getElementById('add-bot').addEventListener('click', () => {
      lobby.push({ name: freeBotName(lobby), isBot: true });
      hostTick();
    });
    document.getElementById('teaching').addEventListener('change', (e) => { teaching = e.target.checked; broadcast(); });
    document.getElementById('start').addEventListener('click', startOnlineGame);
  }

  // ---------- The table ----------

  // What a computer hunter would do, as a hint for teaching mode.
  function hintHtml(player) {
    if (!game.teaching) return '';
    if (game.phase === 'artificer') {
      const pick = Bots.chooseKeep(game, player);
      const card = game.hands[player].find((c) => c.id === pick.keepId);
      return `<p class="hint">💡 Hint: a computer hunter would keep the <b>${label(card)}</b>, the highest card.</p>`;
    }
    const move = Bots.choosePlay(game, player);
    const card = game.hands[player].find((c) => c.id === move.cardId);
    let text = `play the <b>${label(card)}</b>`;
    if (move.target !== null && move.target !== undefined) text += ` on <b>${move.target === player ? 'yourself' : nameOf(move.target)}</b>`;
    if (move.guess) text += `, naming the <b>${label(move.guess)}</b>`;
    return `<p class="hint">💡 Hint: a computer hunter would ${text}. Usually you keep your higher card.</p>`;
  }

  // Things this player has secretly learned that are still true.
  function knowHtml(viewer) {
    const facts = game.known[viewer]
      .map((type, i) => (type && i !== viewer && !game.out[i] ? `<li>${nameOf(i)} holds ${label(type)}</li>` : ''))
      .join('');
    if (!facts) return '';
    return `<div class="know"><b>🤫 What you know</b><ul>${facts}</ul></div>`;
  }

  // A remote player's screen can't be clicked, so it keeps their latest
  // comparison up until they've taken their next turn.
  function displayCompareHtml(viewer) {
    const ev = game.log.slice().reverse().find((e) => e.compare && e.compare[viewer]);
    if (!ev || game.log.some((e) => e.seq > ev.seq && e.actor === viewer)) return '';
    return `<div class="compare-box">${compareHtml(ev, viewer)}</div>`;
  }

  function eventHtml(ev, viewer) {
    if (!ev) return '';
    const secret = viewer !== null && ev.private[viewer];
    return `<div class="event-text">${esc(ev.text)}</div>
      ${secret ? `<div class="event-secret">🤫 Only you: ${esc(secret)}</div>` : ''}`;
  }

  function guideHtml(viewer) {
    const unseen = TH.unseenCounts(game, viewer);
    return `
      <details class="guide" ${storageGet('treasure.guideClosed') ? '' : 'open'}>
        <summary>📜 Card guide <span class="small">(the “left” column counts cards you haven't seen yet this round)</span></summary>
        <table>
          <thead><tr><th>#</th><th>Card</th><th>In deck</th><th>Left</th><th>What it does</th></tr></thead>
          <tbody>
            ${TH.TYPES.map((t) => {
              const c = TH.CARDS[t];
              return `<tr class="${unseen[t] <= 0 ? 'gone' : ''}"><td><b>${c.value}</b></td><td class="nowrap">${c.icon} ${esc(c.name)}</td>
                <td>${c.count}</td><td>${Math.max(0, unseen[t])}</td><td>${esc(c.text)}</td></tr>`;
            }).join('')}
          </tbody>
        </table>
      </details>`;
  }

  function renderTable(hideHand = false) {
    numberKeys = null;
    const display = isDisplay();
    const viewer = hideHand ? null : ui.viewer;
    const acting = actingPlayer();
    const myTurn = game.phase === 'turn' && viewer !== null && game.turn === viewer;
    const myKeep = game.phase === 'artificer' && viewer !== null && game.pending.player === viewer;
    const canClick = myTurn && !display;
    const relayTurn = game.phase === 'turn' && isRelay(game.turn);
    const relayKeep = game.phase === 'artificer' && isRelay(game.pending.player);
    const online = mode === 'host' || mode === 'client';
    const seatInfo = online ? (isHost() ? publicLobby() : lobby) : null;

    let status;
    if (myTurn && display) {
      status = `<div class="your-turn">🎯 Your turn! Say the <b>number</b> of the card to play (1 or 2).
        <div class="say-more">If it picks a player, say their seat number too. For a Goblin Scout, also say the card you guess.</div></div>`;
    } else if (myKeep && display) {
      status = `<div class="your-turn">⚙️ Say the <b>number</b> of the card to keep.
        <div class="say-more">Then say which of the other two goes on the very bottom of the deck.</div></div>`;
    } else if (myTurn) status = 'Your turn: you drew a card. Play one of your two cards.';
    else if (myKeep) status = 'Choose which card to keep.';
    else if (relayTurn || relayKeep) status = `📺 ${nameOf(acting)}'s turn: ask them for a number.`;
    else if (acting !== null) status = game.phase === 'artificer' ? `${nameOf(acting)} is choosing which card to keep…` : `${nameOf(acting)} is taking a turn…`;
    else status = '';

    // Your hand.
    let handHtml = '';
    if (viewer !== null && !game.out[viewer]) {
      const options = myTurn ? TH.playableCards(game, viewer) : game.hands[viewer].map((card) => ({ card, legal: true }));
      handHtml = `
        <div class="hand-label">${mode !== 'local' ? 'Your hand' : `${nameOf(viewer)}'s hand`}</div>
        <div class="hand">
          ${options.map((o, k) => cardHtml(o.card, {
            extraClass: (canClick ? 'playable' : '') + (myTurn && !o.legal ? ' illegal' : ''),
            attrs: `data-card="${o.card.id}" ${!o.legal ? `title="${esc(o.reason)}"` : ''} ${canClick ? 'role="button" tabindex="0"' : ''}`,
            badge: display ? slotNumber(k) : '',
          })).join('')}
        </div>
        ${myTurn && options.some((o) => !o.legal) ? `<p class="small center">📦 ${esc(options.find((o) => !o.legal).reason)}</p>` : ''}
        ${myTurn || myKeep ? hintHtml(viewer) : ''}
        ${knowHtml(viewer)}`;
    } else if (viewer !== null && game.out[viewer]) {
      handHtml = '<div class="hand-hidden">You are out of this round. Watch the others…</div>';
    } else {
      handHtml = '<div class="hand-hidden">Cards are hidden 🔒</div>';
    }

    // Face-down numbered cards, for entering a remote player's choice.
    let relayHtml = '';
    if (relayTurn) {
      relayHtml = `
        <div class="hand-label">📺 ${nameOf(game.turn)}'s cards: click the number they say</div>
        <div class="hand">
          ${game.hands[game.turn].map((_, k) => backHtml({ number: slotNumber(k), extraClass: 'playable', attrs: `data-slot="${k}" role="button" tabindex="0"` })).join('')}
        </div>`;
    }

    const chip = (p, i) => {
      const away = seatInfo && seatInfo[i] && !seatInfo[i].connected;
      // The host can hand any guest's seat to a computer at any time (a drop-out
      // doesn't always show), and give it back.
      const guest = isHost() && lobby[i] && !lobby[i].isHost && !lobby[i].isBot && !isRelay(i) && game.phase !== 'gameOver';
      let replaceBtn = '';
      if (guest && lobby[i].replaced) {
        replaceBtn = `<button class="tiny" data-unreplace="${i}" title="${nameOf(i)} plays again">↩ Back to ${nameOf(i)}</button>`;
      } else if (guest) {
        replaceBtn = `<button class="tiny" data-replace="${i}">🤖 Let a computer play</button>`;
      }
      const coins = '💰'.repeat(p.coins) || '<span class="none">no coins yet</span>';
      return `
        <div class="pchip ${acting === i ? 'active' : ''} ${game.out[i] ? 'out' : ''} ${away ? 'away' : ''}">
          <div class="pname"><span class="seatno" title="Seat number">${seatNumber(i)}</span>
            ${p.isBot ? '🤖 ' : ''}${isRelay(i) ? '📺 ' : ''}${nameOf(i)}${mode !== 'local' && i === me ? ' (you)' : ''}${away ? ' 📴' : ''}</div>
          <div class="coins" title="${coinWord(p.coins)} of ${game.goal}">${coins} <span class="small">${p.coins}/${game.goal}</span></div>
          <div class="tags">
            ${game.out[i] ? '<span class="tag out-tag">❌ Out</span>' : ''}
            ${game.protected[i] ? '<span class="tag safe-tag" title="Nobody can choose them until their next turn">🗡️ Protected</span>' : ''}
            ${!game.out[i] ? `<span class="tag" title="Cards held">🃏 ${game.hands[i].length}</span>` : ''}
            <span class="tag" title="Total value of the cards they've played (breaks ties)">Σ ${TH.playTotal(game, i)}</span>
          </div>
          <div class="playarea">${game.plays[i].map(miniHtml).join('') || '<span class="none">no cards played</span>'}</div>
          ${replaceBtn}
        </div>`;
    };

    const screenButtons = mode === 'local'
      ? relaySeats().map((i) => `<button class="link" data-open-screen="${i}">📺 ${nameOf(i)}'s screen</button>`).join('')
      : '';

    const deckCount = game.deck.length;
    const log = game.log.slice().reverse();

    app.innerHTML = `
      <div class="table">
        <header class="topbar">
          <div><b>💰 Dungeon's Treasure</b> · Round ${game.round} · First to ${game.goal} 💰${roomCode && online ? ` · Room ${esc(roomCode)}` : ''}</div>
          <div class="top-actions">
            ${screenButtons}
            <button class="link" data-rules>Rules</button>
            ${mode === 'local' || isHost() ? `<button class="link" id="teach-toggle">${game.teaching ? 'Teaching: on' : 'Teaching: off'}</button>` : ''}
            ${mode !== 'screen' ? `<button class="link" id="quit">${online ? 'Leave' : 'Quit'}</button>` : ''}
          </div>
        </header>
        <div class="players">${game.players.map(chip).join('')}</div>
        <div class="dungeon">
          <div class="pile">
            ${deckCount ? backHtml() : '<div class="card empty-pile">empty</div>'}
            <div class="pile-label"><b>${deckCount}</b> card${deckCount === 1 ? '' : 's'} left</div>
          </div>
          <div class="pile">
            ${game.setAside ? backHtml({ extraClass: 'aside' }) : '<div class="card empty-pile aside">taken</div>'}
            <div class="pile-label">Set aside<br>face down</div>
          </div>
          ${game.faceUp.length ? `
            <div class="pile face-up">
              <div class="face-up-cards">${game.faceUp.map((c) => miniHtml({ card: c, how: 'played' })).join('')}</div>
              <div class="pile-label">Set aside face up<br>(not in this round)</div>
            </div>` : ''}
        </div>
        <div class="status">${status}</div>
        ${game.lastEvent ? `<div class="event">${eventHtml(game.lastEvent, viewer)}</div>` : '<div class="event quiet">The hunt begins! The dungeon deck is shuffled and everyone holds one card.</div>'}
        ${ui.message ? `<div class="message">${esc(ui.message)}</div>` : ''}
        ${relayHtml}
        ${handHtml}
        ${display && viewer !== null ? displayCompareHtml(viewer) : ''}
        ${log.length > 1 ? `
          <details class="log" ${storageGet('treasure.logOpen') ? 'open' : ''}>
            <summary>📖 What happened this round (${log.length})</summary>
            <ol reversed>${log.map((ev) => `<li>${eventHtml(ev, viewer)}</li>`).join('')}</ol>
          </details>` : ''}
        ${guideHtml(viewer)}
      </div>`;

    app.querySelector('[data-rules]').addEventListener('click', showRules);
    app.querySelector('.guide').addEventListener('toggle', (e) => storageSet('treasure.guideClosed', e.target.open ? '' : '1'));
    // The table is redrawn after every play, so remember whether the log was open.
    const logBox = app.querySelector('details.log');
    if (logBox) logBox.addEventListener('toggle', (e) => storageSet('treasure.logOpen', e.target.open ? '1' : ''));
    app.querySelectorAll('[data-open-screen]').forEach((el) => el.addEventListener('click', () => openScreen(+el.dataset.openScreen)));
    const toggle = document.getElementById('teach-toggle');
    if (toggle) toggle.addEventListener('click', () => {
      game.teaching = !game.teaching;
      teaching = game.teaching;
      rerender();
    });
    const quit = document.getElementById('quit');
    if (quit) quit.addEventListener('click', () => {
      const question = isHost() ? 'Leave? This ends the game for everyone.' : online ? 'Leave this game?' : 'Quit this game?';
      if (confirm(question)) renderTitle();
    });
    app.querySelectorAll('[data-replace]').forEach((el) => el.addEventListener('click', () => {
      const i = +el.dataset.replace;
      if (lobby[i].conn && lobby[i].conn.open && !confirm(`Let a computer play for ${game.players[i].name}? They can rejoin to take their seat back.`)) return;
      lobby[i].replaced = true;
      game.players[i].isBot = true;
      hostTick();
    }));
    app.querySelectorAll('[data-unreplace]').forEach((el) => el.addEventListener('click', () => {
      const i = +el.dataset.unreplace;
      lobby[i].replaced = false;
      game.players[i].isBot = false;
      hostTick();
    }));

    if (canClick) {
      app.querySelectorAll('.hand [data-card]').forEach((el) => {
        const choose = () => chooseCard(viewer, el.dataset.card);
        el.addEventListener('click', choose);
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') choose(); });
      });
    }
    if (relayTurn) {
      const player = game.turn;
      const pickSlot = (k) => chooseCard(player, game.hands[player][k].id);
      app.querySelectorAll('[data-slot]').forEach((el) => {
        el.addEventListener('click', () => pickSlot(+el.dataset.slot));
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') pickSlot(+el.dataset.slot); });
      });
      numberKeys = Object.fromEntries(game.hands[player].map((_, k) => [slotNumber(k), () => pickSlot(k)]));
    }

    // Finish a choice in progress (who to target, what to guess, what to keep).
    const choosing = ui.choosing;
    if (choosing && (canClick || relayTurn) && choosing.player === game.turn && game.hands[game.turn].some((c) => c.id === choosing.cardId)) {
      showChooser();
    } else {
      ui.choosing = null;
    }
    if ((myKeep && !display) || relayKeep) showKeeper(game.pending.player);
  }

  // ---------- Playing a card ----------

  function chooseCard(player, cardId) {
    const option = TH.playableCards(game, player).find((o) => o.card.id === cardId);
    if (!option) return;
    if (!option.legal) {
      ui.message = isRelay(player) ? `${game.players[player].name} can't play that card. ${option.reason}` : option.reason;
      return rerender();
    }
    if (option.danger) {
      const who = isRelay(player) ? `${game.players[player].name} chose the Ancient Dragon. Playing it knocks them out of the round!` : 'Playing the Ancient Dragon knocks you out of the round!';
      if (!confirm(`${who} Play it anyway?`)) return;
    }
    if (TH.CARDS[option.card.type].target) {
      ui.choosing = { player, cardId, target: null };
      return rerender();
    }
    act({ type: 'play', player, cardId });
  }

  // Pick who the card is used on, then (for the Goblin Scout) which card to name.
  function showChooser() {
    const c = ui.choosing;
    const card = game.hands[c.player].find((x) => x.id === c.cardId);
    const info = TH.CARDS[card.type];
    const relay = isRelay(c.player);
    const ask = (q) => (relay ? `Ask ${nameOf(c.player)}: ${q}` : q[0].toUpperCase() + q.slice(1));
    const finish = (target, guess = null) => act({ type: 'play', player: c.player, cardId: c.cardId, target, guess });
    const targets = TH.validTargets(game, c.player, card.type);
    let body;

    if (c.target === null) {
      if (!targets.length) {
        body = `
          <p>Everyone else is protected by a Rogue or out of the round, so the ${esc(info.name)} has no effect.</p>
          <button class="primary big" id="no-effect">Play it with no effect</button>`;
      } else {
        const others = game.players.filter((p) => p.id !== c.player && !game.out[p.id]);
        const list = info.target === 'any' ? [...others, game.players[c.player]] : others;
        body = `
          <p>${ask(info.target === 'any' ? 'who should discard their card and draw a new one?' : 'which player?')}</p>
          <div class="choices">
            ${list.map((p) => {
              const ok = targets.includes(p.id);
              const you = p.id === c.player;
              return `<button class="choice" data-target="${p.id}" ${ok ? '' : 'disabled'}>
                <span class="seatno">${seatNumber(p.id)}</span> ${you ? (relay ? `${nameOf(p.id)} (themselves)` : 'Yourself') : nameOf(p.id)}
                ${ok ? '' : '<span class="small">🗡️ protected</span>'}</button>`;
            }).join('')}
          </div>`;
      }
    } else {
      // Goblin Scout: name a card. You can't name your own card when it's the
      // last of its kind. (Not marked for a 📺 Remote player: that would show
      // whoever is clicking which card they hold.)
      const blocked = (t) => !relay && TH.guessBlocked(game, c.player, t);
      body = `
        <p>${ask(`which card do you think ${nameOf(c.target)} is holding?`)}</p>
        <div class="choices guesses">
          ${TH.TYPES.filter((t) => t !== 'goblin').map((t) => `
            <button class="choice" data-guess="${t}" ${blocked(t) ? 'disabled' : ''}><b>${TH.CARDS[t].value}</b> ${TH.CARDS[t].icon} ${esc(TH.CARDS[t].name)}
              ${blocked(t) ? '<span class="small">you hold the last one</span>' : ''}</button>`).join('')}
        </div>`;
    }

    showOverlay(`
      <h2>${info.icon} ${relay ? `📺 ${nameOf(c.player)} plays the` : 'Play the'} ${esc(info.name)}</h2>
      <p class="small">${esc(info.text)}</p>
      ${body}
      <button class="link" id="cancel">Cancel</button>`);

    const pickTarget = (t) => {
      if (card.type === 'goblin') { ui.choosing = { ...c, target: t }; rerender(); } else finish(t);
    };
    overlay.querySelectorAll('[data-target]').forEach((el) => el.addEventListener('click', () => pickTarget(+el.dataset.target)));
    overlay.querySelectorAll('[data-guess]').forEach((el) => el.addEventListener('click', () => finish(c.target, el.dataset.guess)));
    const none = document.getElementById('no-effect');
    if (none) none.addEventListener('click', () => finish(null));
    document.getElementById('cancel').addEventListener('click', () => { ui.choosing = null; rerender(); });
    if (relay) {
      if (c.target === null) numberKeys = Object.fromEntries(targets.map((t) => [seatNumber(t), () => pickTarget(t)]));
      else numberKeys = Object.fromEntries(TH.TYPES.filter((t) => t !== 'goblin').map((t) => [String(TH.CARDS[t].value), () => finish(c.target, t)]));
    }
  }

  // The Artificer: keep one card, then pick which of the others goes to the very bottom.
  function showKeeper(player) {
    const relay = isRelay(player);
    const hand = game.hands[player];
    const k = ui.keeping && ui.keeping.player === player && hand.some((c) => c.id === ui.keeping.keepId) ? ui.keeping : null;
    const choose = (cardId) => {
      if (!k) {
        if (hand.length <= 2) return act({ type: 'keep', player, keepId: cardId });
        ui.keeping = { player, keepId: cardId };
        return rerender();
      }
      act({ type: 'keep', player, keepId: k.keepId, bottomId: cardId });
    };
    const ask = (q) => (relay ? `Ask ${nameOf(player)}: ${q}` : q[0].toUpperCase() + q.slice(1));
    const slots = hand.map((c, n) => ({ c, n })).filter(({ c }) => !k || c.id !== k.keepId);
    showOverlay(`
      <h2>⚙️ ${relay ? `📺 ${nameOf(player)}'s` : 'Your'} Artificer</h2>
      <p>${k ? ask('which card goes on the <b>very bottom</b> of the deck? The other goes just above it.') : ask(`which card do you <b>keep</b>? The other${hand.length > 2 ? 's go' : ' goes'} on the bottom of the deck.`)}</p>
      <div class="hand">
        ${slots.map(({ c, n }) => (relay
          ? backHtml({ number: slotNumber(n), extraClass: 'playable', attrs: `data-keep="${c.id}" role="button" tabindex="0"` })
          : cardHtml(c, { extraClass: 'playable', attrs: `data-keep="${c.id}" role="button" tabindex="0"` }))).join('')}
      </div>
      ${!relay && !k ? hintHtml(player) : ''}
      ${k ? '<button class="link" id="back-keep">← Choose a different card to keep</button>' : ''}`);
    overlay.querySelectorAll('[data-keep]').forEach((el) => {
      el.addEventListener('click', () => choose(el.dataset.keep));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') choose(el.dataset.keep); });
    });
    const back = document.getElementById('back-keep');
    if (back) back.addEventListener('click', () => { ui.keeping = null; rerender(); });
    if (relay) numberKeys = Object.fromEntries(slots.map(({ c, n }) => [slotNumber(n), () => choose(c.id)]));
  }

  // ---------- End of a round and the game ----------

  function roundSummaryHtml() {
    const r = game.result;
    const winners = r.winners.map(nameOf).join(' & ');
    const ending = game.lastEvent
      ? `<div class="event ending"><b>${r.how === 'last' ? 'How it ended' : 'The last play'}:</b> ${esc(game.lastEvent.text)}</div>`
      : '';

    // Everyone's card at the end: what they still hold, or the card that knocked them out.
    const finalCards = `
      <div class="showdown">
        ${game.players.map((p) => {
          const i = p.id;
          let card = r.hands[i];
          let note = r.winners.includes(i) ? '🏆 wins' : 'still in';
          if (!card) {
            const last = game.plays[i].slice().reverse().find((e) => e.how === 'out' || e.card.type === 'dragon');
            card = last && last.card;
            note = '❌ out';
          }
          if (!card) return '';
          return `
            <div class="played ${r.winners.includes(i) ? 'won' : ''} ${r.hands[i] ? '' : 'knocked'}">
              ${cardHtml(card)}
              <div class="by">${nameOf(i)} · ${note}${r.tieBreak && r.hands[i] ? ` · Σ ${r.totals[i]}` : ''}</div>
            </div>`;
        }).join('')}
      </div>`;

    let html;
    if (r.how === 'last') {
      html = `
        <h2>🏆 ${winners} is the last hunter standing!</h2>
        ${ending}
        <p class="small">Everyone's cards at the end (knocked-out hunters show the card they were holding when they went out):</p>
        ${finalCards}
        <h3 class="crown">🏆 ${winners} finds a coin!</h3>`;
    } else {
      html = `
        <h2>🐉 The dungeon deck ran out!</h2>
        ${ending}
        <p>Everyone still in reveals their card. The highest card wins.</p>
        ${finalCards}
        ${r.tieBreak ? `<p>⚖️ A tie for the highest card! It goes to whoever played the most total value this round (Σ).</p>` : ''}
        <h3 class="crown">🏆 ${winners} ${r.winners.length > 1 ? 'each find' : 'finds'} a coin!</h3>`;
    }
    if (game.log.length > 1) {
      html += `
        <details class="log round-log">
          <summary>📖 Everything that happened this round (${game.log.length} plays)</summary>
          <ol>${game.log.map((ev) => `<li>${esc(ev.text)}</li>`).join('')}</ol>
        </details>`;
    }
    if (r.changeling !== null) {
      html += `<p class="changeling-note">🎭 ${nameOf(r.changeling)} was the only hunter still in who played a Changeling: <b>+1 💰</b></p>`;
    }
    if (r.setAside) html += `<p class="small">The face-down set-aside card was ${label(r.setAside)}.</p>`;
    html += `
      <table class="scores">
        <thead><tr><th>Hunter</th><th>This round</th><th>Coins</th></tr></thead>
        <tbody>
          ${game.players.map((p, i) => `
            <tr class="${r.gains[i] ? 'made' : ''}"><td>${nameOf(i)}</td>
              <td class="pts">${r.gains[i] ? `+${r.gains[i]} 💰` : '–'}</td>
              <td><b>${p.coins}</b> / ${game.goal}</td></tr>`).join('')}
        </tbody>
      </table>`;
    return html;
  }

  function renderRoundEnd() {
    if (mode === 'local' && multiHuman()) ui.viewer = null;
    renderTable(true);
    const waiting = mode === 'client' || mode === 'screen';
    showOverlay(`
      ${roundSummaryHtml()}
      ${waiting
        ? '<p>Waiting for the next round to begin…</p>'
        : `<button class="primary big" id="next-round">Start round ${game.round + 1}</button>
           <p class="small">${nameOf(game.nextStarter)} won the last round, so they go first.</p>`}`);
    const next = document.getElementById('next-round');
    if (next) next.addEventListener('click', () => act({ type: 'nextRound' }));
  }

  function renderGameOver() {
    renderTable(true);
    const ranked = game.players.slice().sort((a, b) => b.coins - a.coins);
    const champs = game.champions.map(nameOf).join(' & ');
    let buttons = '';
    if (mode === 'local') {
      buttons = '<button class="primary big" id="again">Play again</button><button class="secondary big" id="new">New setup</button>';
    } else if (isHost()) {
      buttons = '<button class="primary big" id="again">Play again</button><button class="secondary big" id="lobby">Back to the room</button>';
    } else if (mode === 'client') {
      buttons = '<p>Waiting for the host…</p><button class="secondary big" id="new">Leave</button>';
    }
    showOverlay(`
      ${roundSummaryHtml()}
      <h2 class="crown big-crown">👑 ${champs} ${game.champions.length > 1 ? 'share' : 'claims'} the dragon's treasure!</h2>
      <ol class="final">${ranked.map((p) => `<li><span>${esc(p.name)}</span><b>${p.coins} 💰</b></li>`).join('')}</ol>
      <div class="row">${buttons}</div>`);
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('again', mode === 'local' ? startLocalGame : startOnlineGame);
    on('new', () => (mode === 'local' ? renderSetup() : renderTitle()));
    on('lobby', () => { game = null; hostTick(); });
  }

  // ---------- Rules (its own layer, so the game keeps running underneath) ----------

  function showRules() {
    rulesLayer.innerHTML = `
      <div class="panel">
        <h2>How to play Dungeon's Treasure</h2>
        <div class="rules">
          <p>Rival hunters race through a dragon's dungeon. The game is played over several rounds.
            Win a round to find a 💰 coin. The first to enough coins wins:
            2 players need 6, 3 players 5, 4 players 4, and 5–6 players 3.</p>
          <p><b>Setup each round:</b> the 21 cards are shuffled. One card is set aside face down without anyone
            looking at it. With 2 players, three more are set aside face up. Everyone gets one card.</p>
          <p><b>Your turn:</b> draw a card, then play one of your two cards and do what it says.
            Played cards stay face up in front of you, so everyone can see them.</p>
          <p><b>Knocked out:</b> if a card knocks you out, you show your hand and sit out until the next round.
            Nobody can choose you, and your turns are skipped.</p>
          <p><b>The round ends</b> when only one hunter is left (they win), or after the turn that empties the deck.
            Then everyone still in shows their card and the highest card wins. If that's a tie, whoever played the
            most total value (Σ) this round wins. The winner goes first next round.</p>
          <p><b>The cards</b> (number = value, and how many are in the deck):</p>
          <ul>
            ${TH.TYPES.map((t) => {
              const c = TH.CARDS[t];
              return `<li><b>${c.value} ${c.icon} ${esc(c.name)}</b> (×${c.count}): ${esc(c.text)}</li>`;
            }).join('')}
          </ul>
          <p><b>Details:</b></p>
          <ul>
            <li>If everyone else is protected by a Rogue, a card that picks another player has no effect.
              The Wizard must then pick yourself.</li>
            <li>Wizard: if the deck is empty, the player takes the face-down set-aside card instead.</li>
            <li>Artificer: if only one card is left, draw it and put one back. With an empty deck it does nothing.
              The Mimic's rule doesn't apply while you're choosing.</li>
            <li>Mimic: nobody knows if you were forced to play it or chose to.</li>
            <li>Changeling: the coin is a bonus on top of the round winner's coin, and you get at most one
              even if you played both Changelings.</li>
          </ul>
          <p><b>📺 Remote players</b> see their cards numbered 1, 2… and every hunter has a seat number.
            They say the card number, the seat number of who they pick, and for a Goblin Scout, the card they guess.</p>
        </div>
        <button class="primary" id="close-rules">Close</button>
      </div>`;
    rulesLayer.classList.remove('hidden');
    document.getElementById('close-rules').addEventListener('click', () => {
      rulesLayer.classList.add('hidden');
      rulesLayer.innerHTML = '';
    });
  }

  // Start: a remote screen tab, an invite link, or the title screen.
  const params = new URLSearchParams(location.search);
  if (params.has('screen')) startScreen(+params.get('screen'));
  else if (params.get('join')) renderJoin();
  else renderTitle();
})();
