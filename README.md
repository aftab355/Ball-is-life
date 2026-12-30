# Party Lobby

A real-time web app for hosting small party and board games with friends who are together in person (or on a call). Talking happens out loud; the app hands out secret roles and words, runs the clock, and takes the votes. Players pick a nickname, host a lobby (or join one from the live list on the homepage), share the four-letter code or invite link, and play.

## Games

| Game | Players | How it plays |
| --- | --- | --- |
| 🕵️ **Mafia** | 4–16 | Hidden roles (Mafia, Doctor, Detective, Villagers). A built-in narrator script lets the host read the story aloud and still play. At night *everyone* makes a secret move on their phone (villagers name a suspect), so tapping gives nothing away. Each day is a timed out-loud discussion followed by an in-app vote. Day/night scenes and title cards set the mood. |
| 🎭 **Imposter** | 3–16 | Everyone gets the same secret word except the imposter, who gets a similar word and **doesn't know** it. Ask each other questions out loud, then vote. Wrong votes knock out innocents and the hunt continues. Host options: word packs, custom words (host becomes game master), 1–2 imposters, and a "blank" player with no word who can steal the win by guessing it. |
| 🔀 **Question Swap** | 3–14 | Everyone answers the same secret question except the imposter, whose question is slightly different. All answers appear at once next to the real question. Explain yourselves out loud, then vote. |
| 📸 **Remember When?** | 3–12 | Everyone gets the same made-up group memory (often starring people in the room), except one player who remembers two details differently and doesn't know it. Reminisce out loud, find whose story doesn't add up, then vote. |
| 📍 **Secret Location** | 3–10 | Everyone but the spy knows the location and has a role there. Question each other out loud against the timer, then vote. The spy can win by guessing the location. |
| 👉 **Most Likely To** | 3–20 | "Who is most likely to…?" Everyone votes on a player; you score when you vote with the majority. 8 rounds. |
| 🤥 **Two Truths & a Lie** | 3–16 | Everyone writes two truths and a lie, which are shown in a random order. Spot the lie for +1; your lie earns +1 for each player it fools. |
| 🔮 **Mind Reader** | 3–16 | One player secretly sees a spot on a scale like “Cold ↔ Hot” and types a clue. Everyone else drags a slider on their own phone; closer guesses score more, and the mind reader scores the group's average. |
| 🃏 **Last Card** | 2–10 | Match colour, number or symbol and empty your hand first; say “Last card!” or get caught for +2. The host picks **Normal** (108 cards, draw one, no stacking) or **No Mercy** (168 cards: draw until you can play, stack +2 to +10, 7s swap hands, 0s pass them, Discard All, Skip Everyone, Colour Roulette, and 25 cards knocks you out). Animated 3D table (Three.js: soft shadows, ambient occlusion, light-probe bounce lighting) with a flat fallback when WebGL is missing. Turn timer optional; offline players' turns are played for them. |
| 🍁 **The 6ix Tycoon** (own page: `/tycoon`) | 2–8 | A full-screen 3D property-trading game set in Toronto, from Thorncliffe Park and Kensington Market to Eaton Centre, Aftab Tower and FGTA Centre Court. Hold to power up your throw, watch the dice land, then press GO and hop space by space with a follow camera. Buy, build (limited bank supply), mortgage, trade and bid in live auctions; the website is the bank. Add AI players (easy/normal/hard), pick house rules (double Payday, no rent in Jail, auctions on/off), switch camera (follow/free/top-down) and time of day; procedural sound effects. Knockout or a 30/60/90-minute game. |

## Features

- **Live lobby list** on the homepage, pushed over WebSockets as lobbies open, fill and start. Private lobbies are hidden and can only be joined with the code or link.
- **The server holds all game state**: each player receives only their own view, so roles, words, the location and the spy can't be read from the browser.
- **Auto-reload on deploy**: open tabs notice a new version and reload, so nobody plays on stale code.
- **Reconnects**: a secret token in `localStorage` restores your seat (and your role) after a refresh or a dropped connection.
- **Discussion timers**: for Mafia, Imposter and Secret Location the host picks the discussion length in the lobby. Voting opens when it runs out, or earlier if any player taps "Start the vote now".
- **Host controls**: change game, public/private and max players; kick players; force the next phase if someone is AFK; play again or return to the lobby. If the host leaves, another player becomes host.
- **Room chat** for every game, plus invite-link copying.

## Run it

```bash
npm install
npm start          # http://localhost:3000  (set PORT to change)
npm test           # game-logic unit tests + socket integration test
```

Requires Node 18+.

## Structure

```
server/index.js        Express + Socket.IO: identity, rooms, lobby feed, event handlers
server/games/*.js      One module per game: init / action / check / advance / view (+ tick)
server/games/data.js   Word pairs, locations and prompts
public/                Static single-page client (no build step)
  tycoon/              Full-screen 3D Costa Fortuna page (Three.js and the Fredoka font, served from node_modules)
  app.js               Routing, homepage, lobby and room UI
  games.js             Per-game renderers
  lastcard.js/.css     Last Card's table, animations and sound
  lastcard3d.js        Last Card's 3D table (loaded on demand)
scripts/               Soak tests: simulate-tycoon.js, simulate-lastcard.js (many public tables over real sockets)
test/                  node:test suites
```

### Adding a game

Create `server/games/<id>.js` that exports `{ id, name, emoji, description, minPlayers, maxPlayers, init, action, check, advance, view }`, register it in `server/games/index.js`, and add a renderer with the same `id` in `public/games.js`. `check` receives `ctx.present` (connected players) so phases never wait on someone who has dropped.

## Customising The 6ix Tycoon

- **Surprise cards for everyone:** edit `server/games/tycoon-cards.js` (instructions at the top of the file). On GitHub: open the file, click the pencil, commit; it goes live with the next deploy.
- **Cards for one game:** in the lobby, the host types extra cards, one per line, as `card text | effect`. Effects: `+50`, `-50`, `each +20` (every player pays you), `each -20` (you pay every player), `jail`, `back 3`, `go Eaton Centre`. A card with no effect uses a `$` amount from its text, or is just a message. Choose "Only your own cards" to play with a custom deck (5 or more cards). The host's cards are remembered on their device.
- **House rules in the lobby:** game length, starting cash, double Payday, rent in jail, auctions, building supply, the Tims Run pot, and Overtime for knockout games: after 10/15/25/40 rounds with nobody going broke, rents go ×1.5/×2/×3 and Payday closes, halves or keeps paying $200 (your choice). A chip counts down the last 5 rounds; switch it off to play until someone goes bankrupt.
- **Pieces:** five sculpted characters, each with its own way of moving and sound (the Roadster drives with engine noise and skids into place, the Dwarf stomps, the Rogue dashes, the Queen glides, Hermes soars) (Dwarf Warrior, Hooded Rogue, Roadster, Queen, and Hermes in lilac silver); with more than 4 players the classic pieces and "Chrome Aftab" unlock too. The choice is remembered on that device. Credits in `public/tycoon/models/pieces/CREDITS.md`.
- **Your estate:** tap your panel for a blurred overlay with a simplified board map (owners, buildings, mortgages, where everyone stands), your property list and the selected deed with its build/sell/mortgage buttons.
- **One thing at a time:** what just happened is told on one card at a time (a banner and the money it moved are one card; a burst like three houses is one card with a count). Cards wait while you're using a street card or menu, and hurry along when someone throws. Decision cards are framed so the street you landed on stays in view.
- **Connection you can see:** signal bars in the top bar (tap for the round-trip time), a RECONNECTING badge on any player who drops, and buttons that show they're sending.

## Admin mode

A password-locked control panel at **`/admin`**: live rooms with their players (end a game, close a room, remove a player), announcements that pop up on every player's screen, extra Surprise cards added to every new game, and maintenance mode (blocks new games before an update). Each room has a **Manage** panel: pause/resume (timers freeze), skip ahead, message that room, and for The 6ix Tycoon give/take money, move a player, jail/free them, make it someone's turn, set a street's owner and buildings, end an auction, start/end overtime. Every edit is shown in the game log.

- Turn it on by setting **`ADMIN_PASSWORD`** in the host's environment variables (on Render: the service's Environment page). Without it, admin mode is off.
- Five wrong passwords lock that address out for 15 minutes. Sessions last 12 hours, in that browser tab only.
- Cards added in the panel survive restarts and deploys: the server hands every visitor's browser a sealed copy and takes the newest one back after a restart; the admin's own browser restores them too. "Copy as code" bakes them into `tycoon-cards.js` for good.

## Surviving restarts and crashes

Games live in memory, but they don't disappear when the server restarts (a deploy, a crash, or the host waking from sleep):

- After every change, each player's browser gets a sealed save of the game: compressed and encrypted (AES-256-GCM) with a server key, so players can't read hidden information (Mafia roles, the card deck) or edit it.
- If the first save handed back is an old one, a newer save from another player replaces it, as long as nobody has moved yet.
- When a player reconnects and their room is gone, their browser hands the save back and the game resumes where it was, with timers shifted by the downtime. Only players from that game can restore it, and tampered saves are refused.
- Player ids are derived from each browser's secret token, so everyone is still themselves after a restart.
- Before a planned shutdown (`SIGTERM`), the server pushes out the latest saves and tells players it will be right back.
- An error inside one game is logged instead of crashing the process, so it can't take every other room down with it.
- A game in progress waits 3 hours with nobody connected before it's cleaned up (5 minutes for an empty lobby).

**Set `SNAPSHOT_SECRET`** (any long random string) in the host's environment variables. Without it, the key falls back to Render's `RENDER_SERVICE_ID` (stable, but not secret), or to a random key that changes on every restart, which makes saves unusable after a restart.

## Credits

- 3D houses, tree parks and trucks in The 6ix Tycoon: [Kenney](https://kenney.nl) Starter Kit City Builder and Starter Kit Racing (MIT licence, notices in `public/tycoon/models/*/LICENSE.md`).
- Siren and helicopter sounds: CC0 recordings from OpenGameArt (see `public/tycoon/sfx/CREDITS.md`). Other sounds are generated in code.
- Fonts: Montserrat (SIL Open Font License). 3D engine: three.js (MIT).

## Limitations

- State is kept in memory (with the browser-held saves above as the safety net). It runs as a single process: no horizontal scaling without a shared adapter such as Redis.
- There are no accounts. Names aren't unique, and there's no moderation beyond host kick and chat rate-limiting.
- Talking happens in person or over voice. Mafia has no private Mafia-only chat; the Mafia coordinate by seeing each other's night votes in the app.
