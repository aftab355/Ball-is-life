# 6ix Finance Bro Edition: skill, economics and trading plan (review)

Baseline measured before any change (200 bot games per row, `node scripts/tycoon-balance.js skill=1`):

| | median rounds | p90 | last at halfway won | avg demand |
|---|---|---|---|---|
| Classic 4p | 47 | 152 | 6% | - |
| Classic 6p | 99 | 239 | 3% | - |
| Finance 4p | 54 | 144 | 4% | 0.981 |
| Finance 6p | 93 | 211 | 2% | 0.972 |

Skill check (1 strategic bot against 3 simple bots): Classic 25%, **Finance 19%**.

What the baseline already says:
- **Bots never propose trades.** Every sim so far has had zero trades, which is why games run long
  (sets only form through luck and auctions). Once bots trade (Phase 3), every length number moves,
  Classic's included. Phase 3 will re-baseline Classic with trading bots, so the comparison stays fair.
- **The current market strategy loses money.** The strategic bot does worse than bots that ignore the
  market. Shares are overpriced against what they pay out: the 0.6-landing floor and the owner's own
  landings are counted as dividends, but they pay nothing. Phase 1 fixes this first, because a market
  where the best play is to ignore it can't reward skill.
- **Finance is at the length limit before anything is added.** 4 players: +15% vs Classic (the noise
  at 200 games is about ±5%). Anything that lengthens games has to be paid for in the same phase.

## Critical risks in the plan, and what I'll do instead

1. **Buyout refusal fee paid to the bidder is coercive, and the sims can't detect it.** A rich player
   offers 150% on a poor player's street. The owner either sells or hands over 10%. Every refusal is
   free money for the bidder, so spraying offers has positive value whatever the answer: a tax the
   leader charges everyone else. Bots won't bully the way humans do, so "block the richest player if
   the sims show bullying" will never trigger.
   **Change:** the refusal fee goes into the pot, not to the bidder, so an offer is only worth making
   if you actually want the street. The net-worth leader can't make buyouts, from the start. Lobby
   toggle, default off.
2. **Risk-priced loans are a poverty trap.** Charging the stretched and distressed more is realistic,
   but it taxes exactly the players trying to catch up, and comebacks are already rare
   (2–6% of last-at-halfway players win).
   **Change:** small spreads only (+2 points stretched, +4 distressed) on the bank rate. The loan
   shark stays flat at 30%.
3. **Trades moving the market invite collusion.** Two friends trade a street at 300% to pump a set
   one of them holds shares in, and street values feed mortgage cash.
   **Change:** each trade moves demand by at most ±5%, weighted by how far from market value it was.
   The 5% transfer tax makes wash trades cost real money. Mortgage value is already capped at ×1.5.
4. **Phase 4 contradicts itself.** Transit and utilities stay tradable from turn one, but completing
   them lets the owner go private. Going private would then delist shares people already own.
   **Change:** transit and utility markets stay public for good. Completing a pair unlocks upgrades
   but no private option.
5. **Round counts miss human time.** Trade value panels, counters, contracts and buyout answers add
   decisions, not rounds.
   **Change:** the sims also report actions per round as a proxy. Every new decision gets a timer
   with a safe default: an unanswered buyout counts as refused, with no fee.
6. **The skill check measures bot quality as much as game skill.** It compares two policies, so
   40%+ can come from the simple bot being dumb.
   **Change:** keep the requested check (strategic vs simple), and for the market phases also compare
   the strategic bot with and without that phase's mechanic. That isolates whether the mechanic adds
   skill.

## Other changes to the plan

- **Phase 1.1:** expected dividends will leave out the owner's own landings, which pay nothing. A set
  that isn't paying (broken up) has expected dividends of zero, and its price is held at the floor.
  Round 1 uses the real landing odds from where pieces stand; rounds 2–3 use the board average
  (each space ≈ 1/32 per player per turn). That way prices react to traffic without making "buy just
  before a crowd passes" a free win.
- **Phase 2:** the cycle has to average out to zero drift in demand, otherwise recessions lengthen
  games. The cycle only changes the bank rate; the loan shark stays flat.
- **Phase 3 contracts:** rent immunity is a rent deal at 100% for N landings, so one contract type
  covers both: "X% of the rent at street/set goes to player Y for N rounds or N landings".
  **Taking over a bank loan is dropped:** it's complex, it lets players dump debt, and it's rarely
  useful. It can come back in Phase 5 if wanted.
- **Phase 3 bots:** bots start proposing trades in both editions. This is the biggest expected change
  to game length, likely shorter.
- **Phone UI:** the Economy line lives in the ticker on PC and in the Market panel's header on phones,
  where the top bar has no room. The trade panel shows the verdict first, with two columns of values
  and details behind a tap.

## What holds up without changes

Phase 1 items 2–5, the Phase 2 cycle with announced probabilities, the Phase 3 value panel and
verdict, the transfer tax into the pot, and Phase 5 staying optional.

## Results (400 bot games per row unless noted; `node scripts/tycoon-balance.js`)

| | 4p median / mean | 6p median / mean | strategic bot win rate (4p) | last at halfway won |
|---|---|---|---|---|
| Before (no bot trading) Classic | 46 / 71 | 78 / 105 | 23% | 1–7% |
| Before Finance | 49 / 75 | 95 / 115 | 25% | 1–5% |
| Phase 1 Finance | 50 / 75 | 102 / 120 | 28% | 1–5% |
| Phase 2 Finance (cycle) | 50 / 77 | 99 / 116 | 28% (27% steady) | 1–4% |
| Phase 3+ Classic (bots trade) | 37 / 39 | 38 / 42 | 59% | 5–12% |
| Phase 3+ Finance (bots trade) | 35 / 37 | 36 / 39 | 66% | 7–10% |

- Bots trading is the biggest change: about 4–5 trades a game, and games are about half as long in
  both editions. Finance is now as long as or shorter than Classic.
- Every option was also run on its own (200 games): buyouts, transit sets, inflation, shorts and fire
  sales each leave the mean between 36 and 42 rounds. None slows the game.
- Caveat: the skill numbers overstate game skill, because the simple bots never propose trades.
  Demand averages ×1.01–1.02 with trading, slightly above the ×1.00 target.

## The economist's update (living board, activity-driven cycle, bonds, mortgages, stakes, funds, orders)

400 bot games per row:

| | 4p mean | 6p mean | last at halfway won (4p / 6p) |
|---|---|---|---|
| Classic | 39 | 41 | 9% / 5% |
| Finance | 39 | 43 | 6% / 6% |
| Finance, living board off | 37 | 43 | 7% / 6% |

- The cycle now follows activity: about 43% of rounds in expansion, 10% boom, 33% slowdown, 14% recession,
  phases lasting about 3 rounds. The board spends about half the game at 40 spaces and 14% at 27.
- Game length is unchanged, and Finance stays within 5% of Classic.
- Comebacks did not improve in the sims (6% vs 5–9%); the target was 12–18%. Bots use the new tools
  mechanically, so this measures bot play more than the tools themselves. Worth watching in real games.

- Update: pop-up lots were removed at the owner's request. The living board now only closes 5 spaces in a
  recession. Older saves with leases get them refunded in full.
