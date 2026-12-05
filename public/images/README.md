# Images — Monopoly Bangladesh

Richup's exact image files, copied byte-for-byte from the user's Richup
frontend download (`richup-sources/extracted/resources/images/*.png`).
MD5-verified against the sources. Used in `src/app/page.tsx` (tile art,
deed icons) and `src/app/globals.css` (landing band). No Richup logo or
wordmark is copied — our MONOPOLY / BANGLADESH wordmark stays.

| File | Richup source | Used for |
|---|---|---|
| `surprise.png` (23 KB) | `gF4MBjMi.png` | Surprise tiles (horizontal + vertical) and the Surprise deed icon — replaces the gradient "?" text |
| `treasure-chest.png` (23 KB) | `BKrbTrJ0.png` | Treasure tiles (horizontal + vertical) and the Treasure deed icon — replaces the ChestGlyph SVG |
| `vacation-palm.png` (5 KB) | `n7ikPi7w.png` | Vacation corner tile and the Vacation deed icon — replaces the PalmGlyph SVG |
| `landing-band.png` (105 KB, 1600×551) | `k1RrqHpC.png` | Landing hero `::before` background (`.landing-hero` in globals.css): bottom-anchored, 60vw wide (100vh at ≤1400px), scale-.875 entrance + 1s hero fade — replaces the scattered-emoji background and the Dhaka skyline SVG strip |

## Deliberately NOT copied

- `etXfutrf.png` (two dice on a dark background) — its usage in Richup is
  unconfirmed (its cubes chunk only re-exports the URL); our hero's 3 CSS
  dice match the Anima export of Richup's landing, so it is not used.
- `BNd6znon.png` (team badges) — our Monopoly has no team mode.
- `cxVEzTBI.webp` / `oWee6f7C.webp` (tutorial screenshots) — not UI assets.
- `FEXY8X` / `DiN2b2` / `Kmkq2p.png` (MoreInfo page art) — no such page.
- Favicon, app icons, `og_image.png` — Richup branding, never copied.
- Block/city images: several 404'd even on Richup's own site, and Richup
  renders cities as flag + name (no per-city art) — nothing invented.

## Binary push caveat

These PNGs are binary. The repo's snapshot push (`github push-files`)
builds a UTF-8 text snapshot — the parent must verify the pushed commit
actually contains the `public/images/*.png` files (check the commit on
GitHub after pushing) and use another upload route if they are missing,
or the tile art and landing band will 404 on the live site. A missing
image shows as a broken `<img>` on its tile only; the game still works.
