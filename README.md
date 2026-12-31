# PolyArcade

A self-contained, office-friendly **2D Minimalist / Geometric Browser Arcade Portal** featuring **20 playable games** in 7 categories built with **Vite + TypeScript + Vanilla DOM / HTML5 Canvas 2D**, wrapped behind a working **CalcDesk — Online Calculator & Unit Tools** website cover.

**Live Site:** https://batuhanzi.github.io/polyarcade/

---

## Highlights

- **Stealth Calculator Cover (`CalcDesk`)**: Opens in crisp Light Mode as a working online utility site (**Standard Calculator + live History Tape**, **Unit Converter**, **Percentage**, and **Discount & Margin** tools).
  - **Unlock the Arcade**: Type **`1337`** as a standalone number on the Standard Calculator and press **`=`** (or `Enter`). Computing `1000 + 337 =` evaluates normally without unlocking, and `1337` is never logged in the History Tape. *(Customize `UNLOCK_CODE` in `src/ui/calculator-engine.ts`.)*
  - **Instant Auto-Lock (`0ms`)**: Switching tabs, minimizing the window, losing window focus (`window.blur`), pressing **`Alt+C`**, or clicking the Calculator icon in the header instantly snaps back to CalcDesk, freezes the active game in place, and silences audio. Re-entering `1337 =` returns you right back to your paused game. Idle games credit the time spent locked (up to 8 hours); a manual pause earns nothing.
  - **Always-On Disguise**: Tab title stays `CalcDesk — Online Calculator & Unit Tools` with a calculator favicon, and routing is 100% in-memory (no `#/play/...` hash in the URL).
- **Zero External Runtime Dependencies**: No CDNs, external fonts, analytics, or backend servers — works cleanly behind corporate proxies and firewalls.
- **Silent by Default**: Procedural Web Audio API synthesizer starts muted with a 1-click toggle; every game includes full silent-mode visual feedback (particles, shockwaves, hit-stop, floating popups).
- **Dual Themes**: Instant toggle between **Daylight Office** (default on fresh visits) and **Dark Slate** palettes.
- **Homepage**: A banner with new games, big updates and a pick of the day, rows to continue, for new and updated games and for favourites, and a dated What's New list.
- **English and Turkish**: A TR / EN switch on the games page; the first visit follows the browser. The calculator cover stays in English.
- **Local-Only Persistence**: Personal bests, recency stats, and game saves stay privately in `localStorage` (with resilient in-memory fallback).

---

## All 20 Games

### Arcade
| Game | Description |
| --- | --- |
| **Orbit Swarm** | Geometric bullet-heaven survivor with 4 auto-weapons, mini-bosses, 3-card upgrade drafts, and weapon evolutions. |
| **Ricochet Dash** | 60-second slingshot vector dash with capped slow-motion aiming, wall ricochets, and chain combos. |
| **Prism Breaker** | Geometric brick-breaker with multi-HP prism waves and `M`/`W`/`P`/`L` power-up capsules. |
| **Car Park** | Top-down parking with real steering: 60 levels in three difficulties with a van, a trailer, traffic, barriers and ice (arrow keys or `WASD`, `Space` handbrake, `L` level list). |

### Physics
| Game | Description |
| --- | --- |
| **Vector Putt** | 9-hole geometric mini-golf with angled walls, diamond bumpers, sand traps, boost pads, and warp portals; includes single-hole practice. |
| **Geo Merge** | Lazy-loaded `matter-js` polygon merge sandbox from Dot to Star with chain multipliers and Tier-8 Supernova. |
| **Gravity Flip** | 12-chamber precision gravity-inversion time-trial with coyote time, flip orbs, and a 10 Hz PB ghost replay; includes chamber practice. |

### Puzzle
| Game | Description |
| --- | --- |
| **Circuit Pulse** | Laser & mirror routing puzzles (15 handcrafted + reverse-constructed infinite procedural levels). |
| **Hex Shift** | Flat-top 19-cell hexagonal 2048 slide-merge (`Q W E / A S D` + clickable outer chevrons + drag-swipe). |
| **Tile Tactics** | 5×5 turn-based tactical puzzle with random waves, visible enemy attacks, Void Pits, 3 distinct Wardens, and an upgrade to pick after every wave. |

### Card
| Game | Description |
| --- | --- |
| **PolyHand** | 36-card Latin-square geometric deckbuilder with shape/color flushes, 20 rule modifiers, a deck viewer, and an 8-round shop loop with boss rounds. |
| **Grid Duel** | 3×3 directional card-capture battler with Equal/Plus combo cascades and a 5-match escalating AI Gauntlet. |
| **Pyramid Pulse** | 52-card Sum-to-10 geometric solitaire with streak multipliers, hints, and atomic undo. |

### Board
| Game | Description |
| --- | --- |
| **Chess** | Classic chess against a built-in computer player with 5 levels, full rules, a move list, and step-back review; includes take back, resign and a record per level. |
| **Reversi** | Trap-and-flip disc battle on an 8×8 board against 5 computer levels, with move list and review; includes a flip preview and best of three. |
| **Four Drop** | Quick four-in-a-row disc dropper on a 7×6 board against 5 computer levels, with move list and review; includes best of three. |

### Quiz
| Game | Description |
| --- | --- |
| **Flag Guess** | Name the flags of 195 countries, or find the flag for a name; three lives, harder flags and trickier choices as you go. Flag images from [flag-icons](https://github.com/lipis/flag-icons) (MIT); includes a practice mode for missed flags. |

### Idle
| Game | Description |
| --- | --- |
| **Node Flow** | Directed-graph automation factory with DAG cycle protection, contracts, prestige multipliers, and 8h offline progress. |
| **Micro Ledger** | 2-column resource & live Canvas sparkline incremental with O(1) bulk-buy, research tech tree, prestige, and a permanent shop. |
| **Orbit Miner** | Autonomous orbital mining drone & asteroid harvester with clickable golden comets and sector prestige, with a twist in every sector. |

---

## Local Development

### Prerequisites
- Node.js 20+ (with npm)

### Commands

```bash
# Install dependencies
npm install

# Start local dev server
npm run dev

# Run the unit tests
npm test

# Run the browser tests (first time: npx playwright install chromium)
npm run test:e2e

# Type-check and build production bundle into dist/
npm run build

# Preview production build locally
npm run preview
```

> **Windows PowerShell note**: If PowerShell blocks `npm.ps1` due to ExecutionPolicy, run `npm.cmd` and `npx.cmd` instead (for example `npm.cmd install`, `npm.cmd test`, `npm.cmd run build`).

---

## Deploying to Free GitHub Pages

This repository includes a pre-configured GitHub Actions workflow at `.github/workflows/deploy.yml` and relative asset paths (`base: './'`) so it deploys cleanly on both `https://<user>.github.io/<repo>/` and custom domains.

1. Push to `main`:
   ```bash
   git push origin main
   ```
2. In your GitHub repository, open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The **Deploy PolyArcade to GitHub Pages** workflow runs `npm ci`, `npm test`, `npm run build`, and publishes `./dist` automatically.
