# Sounds — Monopoly Bangladesh

Real recorded sound effects (MP3), played with `HTMLAudioElement`. The
previous Web Audio synthesized effects were replaced in Rebuild 7 because the
user said they were not good enough.

**How they are loaded:** the game loads the files from their free CDNs (see
`SOUND_FILES` in `src/app/page.tsx`). The MP3s are binary, and the repo's
snapshot push only handles text files, so they cannot be pushed into
`public/sounds/` — the local copies in this folder are reference copies of
the same files, kept for convenience.

| File | Used for | Source | Licence |
|---|---|---|---|
| `dice.mp3` (0.8s, loops while rolling) | Dice rolling | `freesound_community` — "rpg dice rolling" (Pixabay ID 95182), via https://github.com/erikzaadi/dnd-fam-ftw (bundled copy, `frontend/public/sound/sfx/dice-roll/freesound_community-rpg-dice-rolling-95182.mp3`) | Pixabay Content License (free to use, no attribution required) |
| `coin.mp3` (2.6s) | Money moves (buy/rent/tax/card) | Mixkit — "Coins sound" (ID 1936), https://assets.mixkit.co/active_storage/sfx/1936/1936-preview.mp3 | Mixkit License (free for commercial use, no attribution required) |
| `card.mp3` (1.1s) | Drawing a Surprise/Treasure card | Mixkit — "Poker card flick" (ID 2001), https://assets.mixkit.co/active_storage/sfx/2001/2001-preview.mp3 | Mixkit License |
| `click.mp3` (0.7s) | Button clicks (Buy, End Turn, trade, auction bids) | Mixkit — "Select click" (ID 900), https://assets.mixkit.co/active_storage/sfx/900/900-preview.mp3 | Mixkit License |
| `buzz.mp3` (3.5s) | Bankruptcy (low fail sting) | Mixkit — "Wrong answer fail notification" (ID 2059), https://assets.mixkit.co/active_storage/sfx/2059/2059-preview.mp3 | Mixkit License |
| `win.mp3` (2.0s) | Game over win fanfare | Mixkit — "Medieval show fanfare announcement" (ID 767), https://assets.mixkit.co/active_storage/sfx/767/767-preview.mp3 | Mixkit License |

Notes:
- SFXMint's dice-roll files (`sfxmint.com/dl/impact-dice-roll-*.mp3`) were
  tried first but their direct downloads need a free API key, so they were
  not used. Pixabay's site/CDN is blocked from this VM, which is why the dice
  sound comes from the GitHub mirror of the same Pixabay file.
- The dice sound is short (0.8s), so it loops for the ~2s roll and is stopped
  when the dice settle.
