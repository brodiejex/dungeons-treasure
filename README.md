# 💰 Dungeon's Treasure

A quick card game of bluffing and deduction for rival hunters racing through a dragon's
dungeon. Each round you hold just one card. On your turn you draw a second card and play
one of the two. Card powers let you peek, swap, guess and challenge your rivals to knock
them out. Be the last hunter standing, or hold the best card when the dungeon deck runs
out, to grab a 💰 coin.

## How to play it

Double-click `index.html` to open it in your web browser. Nothing to install.

- **2–6 players**: any mix of people and computer hunters. First to the goal wins:
  2 players need 6 coins, 3 players 5, 4 players 4, 5–6 players 3.
- **Same device**: when several people share one computer, a "Pass the device" screen
  hides each person's card until they tap *I'm ready*. Secrets (a Cleric peek, a
  Barbarian compare, a Paladin trade) pop up just for that player before the next pass.
- **Teaching mode**: suggests a move and explains it. The **Card guide** under the table
  always shows how many of each card you haven't seen yet this round.
- **Online**: one person chooses *Host an online game* and shares the 4-letter room code
  (or invite link). Everyone else chooses *Join an online game*.

## The cards (21)

| # | Card | In deck | What it does |
|---|---|---|---|
| 0 | 🎭 Changeling | 2 | No effect. End of round: if you're the only hunter still in who played one, gain 💰. |
| 1 | 👺 Goblin Scout | 6 | Pick a player and name a card (not Goblin Scout). If they hold it, they're out. |
| 2 | ☀️ Cleric | 2 | Secretly look at another player's card. |
| 3 | 🪓 Barbarian | 2 | Secretly compare cards with another player. The lower card is out. |
| 4 | 🗡️ Rogue | 2 | Until your next turn, nobody can choose you for card effects. |
| 5 | 🧙 Wizard | 2 | Pick any player (even you). They discard their card and draw a new one. |
| 6 | ⚙️ Artificer | 2 | Draw 2 cards. Keep 1 of your 3 and put 2 on the bottom of the deck. |
| 7 | ⚜️ Paladin | 1 | Trade cards with another player. |
| 8 | 📦 Mimic | 1 | No effect. You must play it if you also hold the Paladin or a Wizard. |
| 9 | 🐉 Ancient Dragon | 1 | The best card to hold. If you play or discard it, you're out. |

When the deck runs out, the highest card still held wins the coin. Ties go to whoever
played the most total value that round (Σ on each player); if that's tied too, they all
get a coin. If two players reach the goal at the same time, the one with more coins wins,
or they share the victory.

## 📺 Remote players (playing over a video call)

For someone who can only watch, for example over Google Meet. They see their cards
numbered **1, 2** and every hunter has a **seat number**. They say the card number, the
seat number of who they pick, and for a Goblin Scout the card they guess. You click their
choices on face-down cards, so you never see their hand. Their secrets (like a Cleric peek)
only appear on their screen. Numbers are used instead of letters because letters like B, D
and P sound alike over a call.

- **One computer:** in *Play on this device*, click a player's type until it says
  **📺 Remote**. When the game starts, open their screen in a new tab, then in Google
  Meet choose *Present → A tab* and share only that tab. Use the website (not the
  double-clicked file) in Chrome.
- **Two devices:** host an online game, have the second device join under the remote
  player's name, and in the room switch them to **📺 Screen only**.

You can also type the numbers on your keyboard.

## How online play works

The host's browser runs the game and sends each player only what they're allowed
to see, so nobody can peek at other hands. Devices connect directly to each other
using [PeerJS](https://peerjs.com/) (WebRTC); PeerJS's free public server only
helps them find each other. The host must keep the page open while playing.

- If a player's connection drops, they can rejoin with the same name and room code.
  Meanwhile the host can tap *Let a computer play* on their seat.
- Online play needs the game served from a web address, not opened as a file.
- A few strict networks (some school or office Wi-Fi) block direct connections.

## Files

| File | What it does |
|---|---|
| `rules.js` | The game rules: cards, turns, knock-outs, coins. No screen code. |
| `bots.js` | How computer hunters choose cards, targets and guesses. |
| `game.js` | The screens and buttons, for both same-device and online games. |
| `online.js` | Connects devices for online play. |
| `style.css` | Colors, card designs and layout. |
| `tests/tests.html` | Open in a browser to run the rules checks. |

## Card art

The full-size originals are PNG files kept in `art/` on the computer they were made on; they
are left out of GitHub because the game doesn't need them. The game loads smaller copies from
`art/cards/` (one `.webp` per card, 640 × 932 pixels) so it stays quick on phones. They're
listed in `CARD_ART` at the top of `game.js`. If a card is left off that list, it uses its
emoji design instead. Face-down cards use `art/cards/back.webp`.

To replace a picture, make a new small copy with the same name, for example:

    ffmpeg -i "art/Dragon Edited.png" -vf "crop=iw-12:ih-12:6:6,scale=640:932" -c:v libwebp -quality 85 art/cards/dragon.webp
