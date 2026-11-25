// Computer hunters: simple, readable strategies for choosing a card.
// They only use what that player could know (their own hand, what they've
// secretly seen, and the cards everyone can see), so they also work on the
// view an online player receives. They are not perfect, which keeps them beatable.

(function (root) {
  'use strict';
  const TH = root.TH || (typeof require !== 'undefined' ? require('./rules.js') : null);

  const val = (type) => TH.CARDS[type].value;
  const pickRandom = (list) => list[Math.floor(Math.random() * list.length)];

  // Go after whoever is closest to winning.
  function pickRival(state, list) {
    if (!list.length) return null;
    const most = Math.max(...list.map((i) => state.players[i].coins));
    return pickRandom(list.filter((i) => state.players[i].coins === most));
  }

  // The card a Goblin Scout should name: the one most likely still hidden.
  function likelyGuess(state, player) {
    const counts = TH.unseenCounts(state, player);
    const options = TH.TYPES.filter((t) => t !== 'goblin' && counts[t] > 0);
    if (!options.length) return TH.TYPES.find((t) => t !== 'goblin' && !TH.guessBlocked(state, player, t));
    const most = Math.max(...options.map((t) => counts[t]));
    return pickRandom(options.filter((t) => counts[t] === most));
  }

  // How good it is to play `card` and keep `keep`, plus who to use it on.
  function planFor(state, player, card, keep) {
    const kv = TH.value(keep);
    const targets = TH.validTargets(state, player, card.type);
    const others = targets.filter((t) => t !== player);
    const known = (t) => state.known[player][t];
    const plan = { cardId: card.id, target: null, guess: null, score: kv * 2 };

    switch (card.type) {
      case 'dragon':
        plan.score -= 100;
        break;
      case 'goblin': {
        if (!others.length) break;
        const sure = others.find((t) => known(t) && known(t) !== 'goblin');
        if (sure !== undefined) {
          plan.target = sure;
          plan.guess = known(sure);
          plan.score += 20;
        } else {
          plan.target = pickRival(state, others);
          plan.guess = likelyGuess(state, player);
          plan.score += 2;
        }
        break;
      }
      case 'cleric': {
        const unknown = others.filter((t) => !known(t));
        plan.target = pickRival(state, unknown.length ? unknown : others);
        plan.score += 1;
        break;
      }
      case 'barbarian': {
        if (!others.length) break;
        const weaker = others.find((t) => known(t) && val(known(t)) < kv);
        if (weaker !== undefined) {
          plan.target = weaker;
          plan.score += 20;
        } else {
          const safe = others.filter((t) => !known(t) || val(known(t)) <= kv);
          plan.target = pickRival(state, safe.length ? safe : others);
          plan.score += kv >= 6 ? 4 : kv <= 3 ? -12 : -2;
        }
        break;
      }
      case 'rogue':
        plan.score += 2;
        break;
      case 'wizard': {
        const dragon = others.find((t) => known(t) === 'dragon');
        if (dragon !== undefined) {
          plan.target = dragon;
          plan.score += 25;
        } else if (others.length) {
          plan.target = pickRival(state, others);
          plan.score += 1;
        } else {
          plan.target = player; // everyone else is protected
          if (keep.type === 'dragon') plan.score -= 100;
        }
        break;
      }
      case 'artificer':
        plan.score += 3;
        break;
      case 'paladin': {
        if (!others.length) break;
        const rich = others.filter((t) => known(t)).sort((a, b) => val(known(b)) - val(known(a)))[0];
        plan.target = rich !== undefined && val(known(rich)) > kv ? rich : pickRival(state, others);
        plan.score += kv <= 3 ? 3 : -2;
        if (keep.type === 'dragon') plan.score -= 30;
        break;
      }
      case 'changeling':
        plan.score += 3;
        break;
    }
    return plan;
  }

  // Returns { cardId, target, guess } for the player whose turn it is.
  function choosePlay(state, player) {
    const hand = state.hands[player];
    let best = null;
    for (const option of TH.playableCards(state, player)) {
      if (!option.legal) continue;
      const keep = hand.find((c) => c.id !== option.card.id);
      const plan = planFor(state, player, option.card, keep);
      if (!best || plan.score > best.score) best = plan;
    }
    return { cardId: best.cardId, target: best.target, guess: best.guess };
  }

  // The Artificer: keep the highest card, return the rest in any order.
  function chooseKeep(state, player) {
    const sorted = state.hands[player].slice().sort((a, b) => TH.value(b) - TH.value(a));
    const rest = sorted.slice(1);
    return { keepId: sorted[0].id, bottomId: rest.length ? pickRandom(rest).id : null };
  }

  const Bots = { choosePlay, chooseKeep };
  if (typeof module !== 'undefined' && module.exports) module.exports = Bots;
  else root.Bots = Bots;
})(typeof window !== 'undefined' ? window : globalThis);
