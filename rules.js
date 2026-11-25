// Dungeon's Treasure — game rules.
// This file knows nothing about screens or buttons. It only holds the game
// state and the rules for changing it, so the host's browser can run the
// real game for online play.

(function (root) {
  'use strict';

  // The 21 cards, in value order. `target` says who the card can be used on:
  // 'other' = another player, 'any' = any player including yourself.
  const CARDS = {
    changeling: { value: 0, name: 'Changeling', count: 2, icon: '🎭',
      text: 'No effect. End of round: if you are the only hunter still in who played one, gain 💰.' },
    goblin: { value: 1, name: 'Goblin Scout', count: 6, icon: '👺', target: 'other',
      text: 'Pick a player and name a card (not Goblin Scout). If they hold it, they\'re out.' },
    cleric: { value: 2, name: 'Cleric', count: 2, icon: '☀️', target: 'other',
      text: 'Secretly look at another player\'s card.' },
    barbarian: { value: 3, name: 'Barbarian', count: 2, icon: '🪓', target: 'other',
      text: 'Secretly compare cards with another player. The lower card is out.' },
    rogue: { value: 4, name: 'Rogue', count: 2, icon: '🗡️',
      text: 'Until your next turn, nobody can choose you for card effects.' },
    wizard: { value: 5, name: 'Wizard', count: 2, icon: '🧙', target: 'any',
      text: 'Pick any player (even you). They discard their card and draw a new one.' },
    artificer: { value: 6, name: 'Artificer', count: 2, icon: '⚙️',
      text: 'Draw 2 cards. Keep 1 of your 3 and put 2 on the bottom of the deck.' },
    paladin: { value: 7, name: 'Paladin', count: 1, icon: '⚜️', target: 'other',
      text: 'Trade cards with another player.' },
    mimic: { value: 8, name: 'Mimic', count: 1, icon: '📦',
      text: 'No effect. You must play it if you also hold the Paladin or a Wizard.' },
    dragon: { value: 9, name: 'Ancient Dragon', count: 1, icon: '🐉',
      text: 'The best card to hold. If you play or discard it, you\'re out.' },
  };
  const TYPES = Object.keys(CARDS);

  // Coins needed to win the game, by number of players.
  const COINS_TO_WIN = { 2: 6, 3: 5, 4: 4, 5: 3, 6: 3 };

  // ---------- Deck ----------

  function buildDeck() {
    const deck = [];
    for (const type of TYPES) {
      for (let k = 1; k <= CARDS[type].count; k++) deck.push({ id: `${type}-${k}`, type });
    }
    return deck;
  }

  function shuffle(cards, random = Math.random) {
    const a = cards.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- Card helpers ----------

  const value = (card) => (card ? CARDS[card.type].value : -1);

  // "🧙 Wizard (5)". Takes a card or a card type.
  function cardLabel(cardOrType) {
    const c = CARDS[typeof cardOrType === 'string' ? cardOrType : cardOrType.type];
    return `${c.icon} ${c.name} (${c.value})`;
  }

  const alivePlayers = (state) => state.players.map((p) => p.id).filter((i) => !state.out[i]);

  // Total value of the cards in a player's play area (breaks ties at the end).
  const playTotal = (state, i) => state.plays[i].reduce((sum, e) => sum + value(e.card), 0);

  // Who a card may be used on right now. Players protected by a Rogue and
  // players out of the round can't be chosen; the Wizard may always pick you.
  function validTargets(state, player, type) {
    const how = CARDS[type].target;
    if (!how) return [];
    const list = alivePlayers(state).filter((i) => i !== player && !state.protected[i]);
    if (how === 'any') list.push(player);
    return list.sort((a, b) => a - b);
  }

  // Every card in the player's hand, with whether it may be played right now.
  function playableCards(state, player) {
    const hand = state.hands[player];
    const forced = hand.some((c) => c.type === 'mimic') && hand.some((c) => c.type === 'paladin' || c.type === 'wizard');
    return hand.map((card) => {
      if (forced && card.type !== 'mimic') {
        return { card, legal: false, reason: 'You must play the Mimic when you also hold the Paladin or a Wizard.' };
      }
      return { card, legal: true, danger: card.type === 'dragon' };
    });
  }

  // How many of each card a player hasn't seen yet this round: not in any play
  // area, not set aside face up, and not in their own hand.
  function unseenCounts(state, player) {
    const counts = {};
    TYPES.forEach((t) => { counts[t] = CARDS[t].count; });
    state.plays.forEach((area) => area.forEach((e) => { counts[e.card.type]--; }));
    state.faceUp.forEach((c) => { counts[c.type]--; });
    if (player !== null && player !== undefined) {
      state.hands[player].forEach((c) => { if (c) counts[c.type]--; });
    }
    return counts;
  }

  // A Goblin Scout can't name a card the player is holding when it's the last
  // one of its kind, because then nobody else can have it.
  function guessBlocked(state, player, type) {
    if (!state.hands[player].some((c) => c && c.type === type)) return false;
    return unseenCounts(state, player)[type] <= 0;
  }

  // ---------- Game flow ----------

  function createGame({ players, teaching = false, random = Math.random, first }) {
    const n = players.length;
    if (n < 2 || n > 6) throw new Error("Dungeon's Treasure needs 2 to 6 players.");
    const state = {
      players: players.map((p, i) => ({ id: i, name: p.name, isBot: !!p.isBot, coins: 0 })),
      teaching,
      goal: COINS_TO_WIN[n],
      round: 0,
      seq: 0,
      history: [],
      random,
    };
    startRound(state, first === undefined ? Math.floor(random() * n) : first);
    return state;
  }

  function startRound(state, first) {
    const n = state.players.length;
    state.round += 1;
    const deck = shuffle(buildDeck(), state.random);
    state.setAside = deck.pop(); // face down, nobody sees it
    state.faceUp = n === 2 ? [deck.pop(), deck.pop(), deck.pop()] : [];
    state.hands = state.players.map(() => [deck.pop()]);
    state.deck = deck; // the top of the deck is the end of the array
    state.plays = state.players.map(() => []);
    state.out = state.players.map(() => false);
    state.protected = state.players.map(() => false);
    // known[a][b]: the card type player a knows player b is holding, or null.
    state.known = state.players.map(() => state.players.map(() => null));
    state.log = [];
    state.lastEvent = null;
    state.pending = null;
    state.result = null;
    state.starter = first;
    state.turn = first;
    beginTurn(state);
  }

  // A turn starts: the Rogue's protection wears off and the player draws.
  function beginTurn(state) {
    state.protected[state.turn] = false;
    state.hands[state.turn].push(state.deck.pop());
    state.phase = 'turn';
  }

  function eliminate(state, p) {
    state.out[p] = true;
    state.protected[p] = false;
    state.hands[p].forEach((card) => state.plays[p].push({ card, how: 'out' }));
    state.hands[p] = [];
    state.players.forEach((_, r) => { state.known[r][p] = null; state.known[p][r] = null; });
  }

  // Player p just got rid of a card of this type. Anyone who knew p held that
  // type can no longer be sure (it might have been the card p just drew).
  function forgetIfPlayed(state, p, type) {
    state.players.forEach((_, r) => { if (state.known[r][p] === type) state.known[r][p] = null; });
  }

  function playCard(state, player, { cardId, target = null, guess = null } = {}) {
    if (state.phase !== 'turn') throw new Error('Not time to play a card.');
    if (player !== state.turn) throw new Error('Not your turn.');
    const option = playableCards(state, player).find((o) => o.card.id === cardId);
    if (!option) throw new Error('That card is not in your hand.');
    if (!option.legal) throw new Error(option.reason);
    const card = option.card;
    const info = CARDS[card.type];

    const targets = validTargets(state, player, card.type);
    if (!info.target || !targets.length) target = null;
    else if (!targets.includes(target)) throw new Error('Choose a player you can target.');
    if (card.type === 'goblin' && target !== null && (!CARDS[guess] || guess === 'goblin')) {
      throw new Error('Name a card other than the Goblin Scout.');
    }

    state.hands[player] = state.hands[player].filter((c) => c.id !== cardId);
    state.plays[player].push({ card, how: 'played' });
    forgetIfPlayed(state, player, card.type);

    const name = (i) => state.players[i].name;
    const ev = {
      seq: ++state.seq, actor: player, card, target,
      guess: card.type === 'goblin' ? guess : null,
      text: `${name(player)} played ${cardLabel(card)}`, private: {},
    };
    const noTarget = () => { ev.text += ', but everyone else is protected by a Rogue, so nothing happens.'; };
    const held = target !== null ? state.hands[target][0] : null;
    const inBefore = alivePlayers(state);

    switch (card.type) {
      case 'changeling':
      case 'mimic':
        ev.text += '.';
        break;

      case 'dragon':
        ev.text += ' and is out of the round!';
        eliminate(state, player);
        break;

      case 'goblin':
        if (target === null) { noTarget(); break; }
        ev.text += ` on ${name(target)}, guessing ${cardLabel(guess)}.`;
        if (held.type === guess) {
          ev.text += ` Right! ${name(target)} is out.`;
          eliminate(state, target);
        } else {
          ev.text += ' Wrong guess.';
        }
        break;

      case 'cleric':
        if (target === null) { noTarget(); break; }
        ev.text += ` and secretly looked at ${name(target)}'s card.`;
        ev.private[player] = `You saw ${name(target)}'s card: ${cardLabel(held)}.`;
        state.known[player][target] = held.type;
        break;

      case 'barbarian': {
        if (target === null) { noTarget(); break; }
        const mine = state.hands[player][0];
        ev.text += ` and compared cards with ${name(target)}.`;
        ev.private[player] = `You compared: your ${cardLabel(mine)} against ${name(target)}'s ${cardLabel(held)}.`;
        ev.private[target] = `${name(player)} compared cards with you: their ${cardLabel(mine)} against your ${cardLabel(held)}.`;
        ev.compare = { [player]: mine, [target]: held }; // only these two may see it
        if (value(mine) === value(held)) {
          ev.text += ' A tie: nobody is out.';
          state.known[player][target] = held.type;
          state.known[target][player] = mine.type;
        } else {
          const loser = value(mine) < value(held) ? player : target;
          ev.text += ` ${name(loser)} has the lower card and is out!`;
          eliminate(state, loser);
        }
        break;
      }

      case 'rogue':
        state.protected[player] = true;
        ev.text += '. Nobody can choose them until their next turn.';
        break;

      case 'wizard': {
        if (target === null) target = ev.target = player; // can't happen: the Wizard may always pick you
        const old = state.hands[target][0];
        const who = target === player ? 'themselves' : name(target);
        ev.text += ` on ${who}.`;
        state.hands[target] = [];
        state.players.forEach((_, r) => { state.known[r][target] = null; });
        if (!old) break;
        state.plays[target].push({ card: old, how: 'discarded' });
        ev.text += ` ${name(target)} discarded ${cardLabel(old)}`;
        if (old.type === 'dragon') {
          ev.text += ' and is out of the round!';
          eliminate(state, target);
        } else if (state.deck.length) {
          state.hands[target] = [state.deck.pop()];
          ev.text += ' and drew a new card.';
        } else if (state.setAside) {
          state.hands[target] = [state.setAside];
          state.setAside = null;
          ev.text += ' and took the face-down set-aside card.';
        } else {
          ev.text += '.';
        }
        break;
      }

      case 'artificer': {
        const drew = Math.min(2, state.deck.length);
        if (!drew) { ev.text += ', but the deck is empty, so nothing happens.'; break; }
        for (let k = 0; k < drew; k++) state.hands[player].push(state.deck.pop());
        state.players.forEach((_, r) => { if (r !== player) state.known[r][player] = null; });
        ev.text += `, drew ${drew} card${drew > 1 ? 's' : ''} and will put ${drew} back on the bottom of the deck.`;
        state.pending = { player, drew };
        state.phase = 'artificer';
        break;
      }

      case 'paladin': {
        if (target === null) { noTarget(); break; }
        const mine = state.hands[player];
        state.hands[player] = state.hands[target];
        state.hands[target] = mine;
        // Whatever anyone knew about one hand now belongs to the other.
        state.players.forEach((_, r) => {
          const a = state.known[r][player];
          state.known[r][player] = state.known[r][target];
          state.known[r][target] = a;
        });
        state.known[player][target] = mine[0] ? mine[0].type : null;
        state.known[target][player] = held ? held.type : null;
        ev.text += ` and traded cards with ${name(target)}.`;
        if (mine[0] && held) {
          ev.private[player] = `You gave ${name(target)} your ${cardLabel(mine[0])} and got ${cardLabel(held)}.`;
          ev.private[target] = `${name(player)} took your ${cardLabel(held)} and gave you ${cardLabel(mine[0])}.`;
        }
        break;
      }
    }

    ev.out = inBefore.filter((i) => state.out[i]); // who this play knocked out
    state.lastEvent = ev;
    state.log.push(ev);
    if (state.phase === 'turn') endTurn(state);
  }

  // The Artificer's second step: keep one card, put the rest on the bottom of
  // the deck. `bottomId` is the card that goes to the very bottom.
  function keepCards(state, player, { keepId, bottomId } = {}) {
    if (state.phase !== 'artificer' || !state.pending || state.pending.player !== player) {
      throw new Error('Not time to choose a card to keep.');
    }
    const hand = state.hands[player];
    const keep = hand.find((c) => c.id === keepId);
    if (!keep) throw new Error('That card is not in your hand.');
    const rest = hand.filter((c) => c !== keep);
    const bottom = rest.find((c) => c.id === bottomId) || rest[0];
    const others = rest.filter((c) => c !== bottom);
    state.deck.unshift(bottom, ...others);
    state.hands[player] = [keep];
    if (state.lastEvent) state.lastEvent.text = state.lastEvent.text.replace(' and will put ', ', kept one and put ');
    state.pending = null;
    state.phase = 'turn';
    endTurn(state);
  }

  function endTurn(state) {
    if (alivePlayers(state).length <= 1 || state.deck.length === 0) return finishRound(state);
    const n = state.players.length;
    let next = state.turn;
    do { next = (next + 1) % n; } while (state.out[next]);
    state.turn = next;
    beginTurn(state);
  }

  function finishRound(state) {
    const alive = alivePlayers(state);
    let winners;
    let how;
    let tieBreak = false;
    if (alive.length === 1) {
      how = 'last';
      winners = alive;
    } else {
      how = 'deck';
      const best = Math.max(...alive.map((i) => value(state.hands[i][0])));
      winners = alive.filter((i) => value(state.hands[i][0]) === best);
      if (winners.length > 1) {
        tieBreak = true;
        const top = Math.max(...winners.map((i) => playTotal(state, i)));
        winners = winners.filter((i) => playTotal(state, i) === top);
      }
    }

    const changelings = alive.filter((i) => state.plays[i].some((e) => e.card.type === 'changeling'));
    const changeling = changelings.length === 1 ? changelings[0] : null;

    const gains = state.players.map(() => 0);
    winners.forEach((i) => { gains[i] += 1; });
    if (changeling !== null) gains[changeling] += 1;
    state.players.forEach((p, i) => { p.coins += gains[i]; });

    state.result = {
      round: state.round, how, winners, tieBreak, changeling, gains,
      hands: state.hands.map((h, i) => (state.out[i] ? null : h[0] || null)),
      totals: state.players.map((_, i) => playTotal(state, i)),
      setAside: state.setAside,
    };
    state.history.push(state.result);
    state.pending = null;
    state.nextStarter = winners[Math.floor(state.random() * winners.length)];

    const most = Math.max(...state.players.map((p) => p.coins));
    if (most >= state.goal) {
      state.champions = state.players.filter((p) => p.coins === most).map((p) => p.id);
      state.phase = 'gameOver';
    } else {
      state.phase = 'roundEnd';
    }
  }

  function nextRound(state) {
    if (state.phase !== 'roundEnd') throw new Error('The round is not over yet.');
    startRound(state, state.nextStarter);
  }

  // ---------- Online play ----------

  // A copy of the game for one player: other hands, the deck, the set-aside
  // card and other players' secrets are hidden until the round is over.
  function viewFor(state, player) {
    const { random, ...rest } = state;
    const view = JSON.parse(JSON.stringify(rest));
    const over = state.phase === 'roundEnd' || state.phase === 'gameOver';
    view.hands = state.hands.map((h, i) => (i === player || over ? view.hands[i] : h.map(() => null)));
    view.deck = state.deck.map(() => null);
    if (state.setAside && !over) view.setAside = { hidden: true };
    view.known = state.known.map((row, i) => (i === player ? row : row.map(() => null)));
    const strip = (ev) => {
      ev.private = ev.private[player] ? { [player]: ev.private[player] } : {};
      if (ev.compare && !ev.compare[player]) delete ev.compare;
    };
    view.log.forEach(strip);
    if (view.lastEvent) strip(view.lastEvent);
    return view;
  }

  // A move sent by a player: { type: 'play', cardId, target, guess } or
  // { type: 'keep', keepId, bottomId } (the Artificer's choice).
  function applyAction(state, player, action) {
    if (!action) throw new Error('Missing action.');
    if (action.type === 'play') return playCard(state, player, action);
    if (action.type === 'keep') return keepCards(state, player, action);
    throw new Error('Unknown action.');
  }

  const TH = {
    CARDS, TYPES, COINS_TO_WIN, buildDeck, shuffle, value, cardLabel,
    alivePlayers, playTotal, validTargets, playableCards, unseenCounts, guessBlocked,
    createGame, playCard, keepCards, nextRound, viewFor, applyAction,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = TH;
  else root.TH = TH;
})(typeof window !== 'undefined' ? window : globalThis);
