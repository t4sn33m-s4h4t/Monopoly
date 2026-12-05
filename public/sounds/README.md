# Sounds — Monopoly Bangladesh

Real recorded sound effects (MP3), played with `HTMLAudioElement`.

## Richup's exact sounds (exact-files pass, 2026-12-05)

Every game-event sound is Richup's own MP3 file, copied byte-for-byte from
the user's Richup frontend download (`richup-sources/extracted/resources/sounds/*.mp3`)
into this folder and wired in `src/app/page.tsx` (`RICHUP_SOUNDS` /
`playRichup`). The event table is `richup-sources/game-logic.md` §9.2.

| File | Richup event |
|---|---|
| `chat-in.mp3` (0.52s) | Incoming chat message from another player (no mention) |
| `chat-mention.mp3` (0.55s) | Incoming chat message that mentions you |
| `chat-out.mp3` (0.53s) | Your own chat message sent |
| `player-in.mp3` (1.31s) | A player joined the game |
| `player-out.mp3` (1.78s) | A player left / was kicked / went bankrupt / timed out |
| `new-trade.mp3` (2.19s) | A new trade offer arrives addressed to you |
| `new-trade-other.mp3` (2.19s) | A trade exists between other players |
| `game-start.mp3` (4.86s) | Game started |
| `dice.mp3` (0.72s) | Dice rolled (played once per roll, no loop) |
| `trade-accept.mp3` (2.53s) | "X accepted a trade created by Y" |
| `trade-decline.mp3` (2.04s) | "X declined a trade" / "X canceled the trade" (same file in Richup) |
| `purchase.mp3` (2.40s) | "X bought <property>" (incl. auction wins) |
| `sell.mp3` (2.35s) | "X sold <property>" |
| `prison-out.mp3` (2.09s) | Got out of prison (bail / Pardon / doubles) |
| `suspended.mp3` (3.34s) | Sent to prison / landed on Vacation |
| `city-level-up.mp3` (2.90s) | Bought a house / hotel |
| `city-level-down.mp3` (0.84s) | Destroyed a house / hotel |
| `general-payment.mp3` (1.63s) | Rent / tax paid out |
| `general-earn.mp3` (1.54s) | Passed / landed on Start, received reward |
| `bonus-card.mp3` (2.80s) | Drew a Surprise / Treasure card |
| `your-turn.mp3` (0.37s) | Your turn starts (repeats every 1 minute until you roll) |
| `game-over-win.mp3` (2.59s) | Game over — you won |
| `game-over-lose.mp3` (5.09s) | Game over — you lost |
| `bid.mp3` (1.72s) | Auction started / each bid placed |
| `mortgage.mp3` (4.56s) | "X mortgaged <property>" |
| `mortgage-lift.mp3` (3.61s) | "X lifted the mortgage of <property>" |
| `more-time.mp3` (2.7 KB) | "Ask for more time" prompt appears (clock tight). The only sound with no MP3 file in Richup's bundle — it is embedded base64 in their `useNow` JS; extracted here. |

There is deliberately NO sound for landing on a tile in general, ending
your turn, rolling doubles per se, or a plain turn change to another
player — Richup plays none for those.

## Other files in this folder

| File | Used for | Source | Licence |
|---|---|---|---|
| `click.mp3` (0.7s) | Button clicks (Buy, End Turn, trade, auction bids) — our own UI feedback, not a Richup event sound | Mixkit — "Select click" (ID 900), https://assets.mixkit.co/active_storage/sfx/900/900-preview.mp3 | Mixkit License |
| `buzz.mp3`, `card.mp3`, `coin.mp3`, `win.mp3` | **UNUSED since the exact-files pass** — the old free-library clips (Mixkit / Pixabay dice). Kept as reference copies only; nothing in `page.tsx` loads them anymore. | Mixkit / Pixabay (see git history) | Mixkit / Pixabay Content License |

## Binary push caveat

These MP3s are binary. The repo's snapshot push (`github push-files`)
builds a UTF-8 text snapshot and the earlier README noted binaries cannot
be pushed through it — the parent must verify the pushed commit actually
contains the `public/sounds/*.mp3` files (check the commit on GitHub after
pushing) and use another upload route if they are missing, or the sounds
will 404 on the live site. The code falls back to silence if a file fails
to load (`play().catch(() => undefined)`), so a missing file never breaks
the game.
