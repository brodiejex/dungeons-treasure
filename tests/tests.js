// Rules checks. Open tests/tests.html in a browser to run them.

(function (root) {
  'use strict';
  const TH = root.TH;
  const Bots = root.Bots;
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, error: e.message }); }
  }
  function eq(actual, expected, msg) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${msg || 'Expected'} ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  }
  function throws(fn, msg) {
    try { fn(); } catch (e) { return; }
    throw new Error(msg || 'Expected an error');
  }

  // Short ways to make cards and rig a game for a test.
  let nextId = 0;
  const c = (type) => ({ id: `${type}-t${nextId++}`, type });
  // hands: one array per player (the player whose turn it is holds 2 cards).
  function rig(hands, { deck = [c('goblin'), c('goblin'), c('goblin')], turn = 0, setAside = c('rogue') } = {}) {
    const game = TH.createGame({ players: hands.map((_, i) => ({ name: `P${i}` })), first: turn });
    game.hands = hands.map((h) => h.slice());
    game.deck = deck.slice();
    game.setAside = setAside;
    game.faceUp = [];
    game.turn = turn;
    game.phase = 'turn';
    return game;
  }
  const play = (game, card, target = null, guess = null) => TH.playCard(game, game.turn, { cardId: card.id, target, guess });

  test('Deck has 21 cards with unique ids', () => {
    const deck = TH.buildDeck();
    eq(deck.length, 21);
    eq(new Set(deck.map((x) => x.id)).size, 21);
    eq(deck.filter((x) => x.type === 'goblin').length, 6);
  });

  test('Setup: 1 set aside, 1 card each, starter draws a second', () => {
    const g = TH.createGame({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], first: 1 });
    eq(g.hands.map((h) => h.length), [1, 2, 1]);
    eq(g.deck.length, 21 - 1 - 3 - 1);
    eq(g.faceUp.length, 0);
    eq(g.goal, 5);
  });

  test('Two players: 3 more cards set aside face up, goal 6 coins', () => {
    const g = TH.createGame({ players: [{ name: 'A' }, { name: 'B' }], first: 0 });
    eq(g.faceUp.length, 3);
    eq(g.deck.length, 21 - 1 - 3 - 2 - 1);
    eq(g.goal, 6);
  });

  test('Coins to win by player count', () => eq([2, 3, 4, 5, 6].map((n) => TH.COINS_TO_WIN[n]), [6, 5, 4, 3, 3]));

  test('Goblin Scout: right guess knocks the player out', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('rogue')], [c('cleric')], [c('wizard')]]);
    play(g, goblin, 1, 'cleric');
    eq(g.out, [false, true, false]);
    eq(g.plays[1].map((e) => e.how), ['out']);
    eq(g.turn, 2);
  });

  test('A play records who it knocked out', () => {
    const scout = c('goblin');
    const hit = rig([[scout, c('rogue')], [c('wizard')], [c('cleric')]]);
    play(hit, scout, 1, 'wizard');
    eq(hit.lastEvent.out, [1]);
    const scout2 = c('goblin');
    const miss = rig([[scout2, c('rogue')], [c('wizard')], [c('cleric')]]);
    play(miss, scout2, 1, 'paladin');
    eq(miss.lastEvent.out, []);
    const dragon = c('dragon');
    const self = rig([[dragon, c('rogue')], [c('wizard')], [c('cleric')]]);
    play(self, dragon);
    eq(self.lastEvent.out, [0]);
  });

  test('Goblin Scout: wrong guess does nothing', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('rogue')], [c('cleric')], [c('wizard')]]);
    play(g, goblin, 1, 'wizard');
    eq(g.out, [false, false, false]);
  });

  test('Goblin Scout: your own card is blocked only when it is the last one', () => {
    const g = rig([[c('goblin'), c('dragon')], [c('rogue')], [c('cleric')]]);
    eq(TH.guessBlocked(g, 0, 'dragon'), true, 'Only Dragon, in my hand:');
    const w = rig([[c('goblin'), c('wizard')], [c('rogue')], [c('cleric')]]);
    eq(TH.guessBlocked(w, 0, 'wizard'), false, 'Another Wizard is still out there:');
    w.plays[1].push({ card: c('wizard'), how: 'played' });
    eq(TH.guessBlocked(w, 0, 'wizard'), true, 'The other Wizard was played:');
    eq(TH.guessBlocked(w, 0, 'dragon'), false, 'A card I am not holding:');
    eq(Bots.choosePlay(g, 0).guess === 'dragon', false, 'Computer never names it:');
  });

  test('Goblin Scout cannot name the Goblin Scout', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('rogue')], [c('goblin')]]);
    throws(() => play(g, goblin, 1, 'goblin'));
  });

  test('Cleric: you learn the card secretly', () => {
    const cleric = c('cleric');
    const g = rig([[cleric, c('rogue')], [c('paladin')], [c('wizard')]]);
    play(g, cleric, 1);
    eq(g.known[0][1], 'paladin');
    eq(g.lastEvent.private[0].includes('Paladin'), true);
    eq(TH.viewFor(g, 2).lastEvent.private, {});
  });

  test('Barbarian: lower card is out', () => {
    const barb = c('barbarian');
    const g = rig([[barb, c('wizard')], [c('cleric')], [c('wizard')]]);
    play(g, barb, 1);
    eq(g.out, [false, true, false]);
  });

  test('Barbarian: you can lose your own compare', () => {
    const barb = c('barbarian');
    const g = rig([[barb, c('goblin')], [c('cleric')], [c('wizard')]]);
    play(g, barb, 1);
    eq(g.out, [true, false, false]);
  });

  test('Barbarian: a tie knocks nobody out', () => {
    const barb = c('barbarian');
    const g = rig([[barb, c('wizard')], [c('wizard')], [c('cleric')]]);
    play(g, barb, 1);
    eq(g.out, [false, false, false]);
    eq(g.known[1][0], 'wizard');
  });

  test('Barbarian: only the two players get to see both cards', () => {
    const barb = c('barbarian');
    const g = rig([[barb, c('wizard')], [c('cleric')], [c('rogue')]]);
    play(g, barb, 1);
    eq(g.lastEvent.compare[0].type, 'wizard');
    eq(g.lastEvent.compare[1].type, 'cleric');
    eq(TH.viewFor(g, 0).lastEvent.compare[1].type, 'cleric');
    eq(TH.viewFor(g, 1).lastEvent.compare[0].type, 'wizard');
    eq(TH.viewFor(g, 2).lastEvent.compare, undefined);
    eq(TH.viewFor(g, 2).log[0].compare, undefined);
  });

  test('Rogue: protected until your next turn', () => {
    const rogue = c('rogue');
    const g = rig([[rogue, c('wizard')], [c('goblin'), c('cleric')]]);
    play(g, rogue);
    eq(g.protected[0], true);
    eq(TH.validTargets(g, 1, 'goblin'), []);
    play(g, g.hands[1][0], null, null); // goblin with nobody to target: no effect
    eq(g.protected[0], false, 'Protection ends when your turn starts:');
  });

  test('Everyone protected: the Wizard must pick yourself', () => {
    const wiz = c('wizard');
    const g = rig([[wiz, c('cleric')], [c('goblin')]]);
    g.protected[1] = true;
    eq(TH.validTargets(g, 0, 'wizard'), [0]);
    throws(() => play(g, wiz, 1));
    play(g, wiz, 0);
    eq(g.plays[0].map((e) => e.card.type), ['wizard', 'cleric']);
  });

  test('Wizard: target discards and draws', () => {
    const wiz = c('wizard');
    const top = c('paladin');
    const g = rig([[wiz, c('cleric')], [c('goblin')], [c('rogue')]], { deck: [c('goblin'), c('goblin'), top] });
    play(g, wiz, 1);
    eq(g.hands[1][0].type, 'paladin'); // (then player 1 draws for their turn)
    eq(g.plays[1].map((e) => e.how), ['discarded']);
  });

  test('Wizard: discarding the Dragon knocks you out', () => {
    const wiz = c('wizard');
    const g = rig([[wiz, c('cleric')], [c('dragon')], [c('rogue')]]);
    play(g, wiz, 1);
    eq(g.out[1], true);
    eq(g.hands[1], []);
  });

  test('Wizard with an empty deck: take the set-aside card', () => {
    const wiz = c('wizard');
    const aside = c('artificer');
    const g = rig([[wiz, c('cleric')], [c('goblin')]], { deck: [], setAside: aside });
    play(g, wiz, 1);
    eq(g.result.hands[1].type, 'artificer');
  });

  test('Mimic must be played with the Paladin or a Wizard', () => {
    const mimic = c('mimic');
    const wiz = c('wizard');
    const g = rig([[mimic, wiz], [c('goblin')]]);
    eq(TH.playableCards(g, 0).map((o) => o.legal), [true, false]);
    throws(() => play(g, wiz, 1));
    const g2 = rig([[c('mimic'), c('cleric')], [c('goblin')]]);
    eq(TH.playableCards(g2, 0).map((o) => o.legal), [true, true]);
  });

  test('Playing the Dragon knocks you out', () => {
    const dragon = c('dragon');
    const g = rig([[dragon, c('cleric')], [c('goblin')], [c('rogue')]]);
    play(g, dragon);
    eq(g.out[0], true);
    eq(g.plays[0].map((e) => e.card.type), ['dragon', 'cleric']);
  });

  test('Paladin: trade cards', () => {
    const pal = c('paladin');
    const g = rig([[pal, c('cleric')], [c('dragon')], [c('rogue')]]);
    play(g, pal, 1);
    eq(g.hands[0].map((x) => x.type), ['dragon']);
    eq(g.hands[1][0].type, 'cleric');
    eq(g.known[0][1], 'cleric');
    eq(g.known[1][0], 'dragon');
  });

  test('Artificer: keep one, two go to the bottom in your order', () => {
    const art = c('artificer');
    const a = c('cleric');
    const b = c('paladin');
    const keepMe = c('wizard');
    const g = rig([[art, keepMe], [c('goblin')]], { deck: [c('goblin'), c('rogue'), a, b] });
    play(g, art);
    eq(g.phase, 'artificer');
    eq(g.hands[0].length, 3);
    TH.keepCards(g, 0, { keepId: keepMe.id, bottomId: a.id });
    eq(g.hands[0].map((x) => x.type), ['wizard']);
    eq(g.deck.slice(0, 2).map((x) => x.type), ['cleric', 'paladin']);
  });

  test('Artificer with one card left: draw one, return one', () => {
    const art = c('artificer');
    const g = rig([[art, c('wizard')], [c('goblin')]], { deck: [c('cleric')] });
    play(g, art);
    eq(g.hands[0].length, 2);
    TH.keepCards(g, 0, { keepId: g.hands[0][0].id });
    eq(g.phase, 'turn', 'The returned card is still in the deck, so the round goes on:');
    eq(g.deck.length, 0, 'Next player drew it:');
  });

  test('Deck runs out: highest card wins a coin', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('rogue')], [c('cleric')], [c('wizard')]], { deck: [] });
    play(g, goblin, 1, 'paladin');
    eq(g.phase, 'roundEnd');
    eq(g.result.winners, [2]);
    eq(g.players.map((p) => p.coins), [0, 0, 1]);
  });

  test('Tie: most total value in your play area wins', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('wizard')], [c('wizard')]], { deck: [] });
    g.plays[1] = [{ card: c('cleric'), how: 'played' }]; // 2 vs Goblin's 1
    play(g, goblin, 1, 'paladin');
    eq(g.result.tieBreak, true);
    eq(g.result.winners, [1]);
  });

  test('Last hunter standing wins a coin, and starts next round', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('rogue')], [c('cleric')]]);
    play(g, goblin, 1, 'cleric');
    eq(g.result.how, 'last');
    eq(g.players[0].coins, 1);
    TH.nextRound(g);
    eq(g.round, 2);
    eq(g.turn, 0);
  });

  test('Changeling: the only one still in who played it gains a coin', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('rogue')], [c('cleric')], [c('wizard')]], { deck: [] });
    g.plays[1] = [{ card: c('changeling'), how: 'played' }];
    play(g, goblin, 2, 'cleric');
    eq(g.result.changeling, 1);
    eq(g.players.map((p) => p.coins), [0, 1, 1]);
  });

  test('Changeling: two players with one means no coin', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('rogue')], [c('cleric')], [c('wizard')]], { deck: [] });
    g.plays[1] = [{ card: c('changeling'), how: 'played' }];
    g.plays[2] = [{ card: c('changeling'), how: 'played' }];
    play(g, goblin, 2, 'cleric');
    eq(g.result.changeling, null);
  });

  test('Game ends when someone reaches the goal', () => {
    const goblin = c('goblin');
    const g = rig([[goblin, c('rogue')], [c('cleric')]]);
    g.players[0].coins = g.goal - 1;
    play(g, goblin, 1, 'cleric');
    eq(g.phase, 'gameOver');
    eq(g.champions, [0]);
  });

  test('View hides other hands and the deck', () => {
    const g = TH.createGame({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], first: 0 });
    const v = TH.viewFor(g, 1);
    eq(v.hands[0], [null, null]);
    eq(v.hands[1].length, 1);
    eq(v.deck.every((x) => x === null), true);
    eq(v.setAside, { hidden: true });
  });

  test('Computer hunters finish 300 games without breaking a rule', () => {
    for (let k = 0; k < 300; k++) {
      const n = 2 + (k % 5);
      const g = TH.createGame({ players: Array.from({ length: n }, (_, i) => ({ name: `B${i}`, isBot: true })) });
      let steps = 0;
      while (g.phase !== 'gameOver') {
        if (++steps > 5000) throw new Error('Game never ended');
        if (g.phase === 'roundEnd') TH.nextRound(g);
        else if (g.phase === 'artificer') TH.keepCards(g, g.pending.player, Bots.chooseKeep(TH.viewFor(g, g.pending.player), g.pending.player));
        else {
          const before = TH.buildDeck().length;
          const count = g.deck.length + g.hands.flat().length + g.plays.flat().length + g.faceUp.length + (g.setAside ? 1 : 0);
          if (count !== before) throw new Error(`Cards went missing: ${count}`);
          const move = Bots.choosePlay(TH.viewFor(g, g.turn), g.turn);
          TH.playCard(g, g.turn, move);
        }
      }
    }
  });

  // Show the results (in a browser), or print them (from the command line).
  const passed = results.filter((r) => r.ok).length;
  if (typeof document !== 'undefined') {
    document.getElementById('results').innerHTML =
      `<h2 class="${passed === results.length ? 'ok' : 'bad'}">${passed} of ${results.length} checks passed</h2>` +
      results.map((r) => `<div class="${r.ok ? 'ok' : 'bad'}">${r.ok ? '✔' : '✘'} ${r.name}${r.ok ? '' : ` — ${r.error}`}</div>`).join('');
  } else {
    results.forEach((r) => console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` — ${r.error}`}`));
    console.log(`${passed} of ${results.length} checks passed`);
  }
})(typeof window !== 'undefined' ? window : globalThis);
