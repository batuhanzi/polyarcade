# PolyArcade

A self-contained, office-friendly **2D Minimalist / Geometric Browser Arcade Portal** featuring 7 playable games built with **Vite + TypeScript + Vanilla DOM / HTML5 Canvas 2D**.

- **Zero external runtime dependencies**: No external fonts, CDNs, or trackers.
- **Silent by default**: Procedural Web Audio API synthesizer starts muted; full tactile visual feedback works silently.
- **Dual themes**: Instant toggle between **Dark Slate** and **Daylight Office** palettes.
- **Local-only persistence**: Personal bests and game saves stay in `localStorage` (with automatic in-memory fallback).

## Included Games

| Game | Genre | Description |
| --- | --- | --- |
| **Vector Putt** | Physics | 9-hole geometric mini-golf with bumpers, portals, and par scoring (lowest strokes wins). |
| **Geo Merge** | Physics | Polygon merge physics sandbox from Dot to Star with combo chains. |
| **Orbit Swarm** | Arcade | Minimalist bullet-heaven survivor with auto-weapons and 3-card upgrade drafts. |
| **PolyHand** | Card | 36-card geometric deckbuilder with shape/color synergies and rule modifiers. |
| **Circuit Pulse** | Puzzle | Laser & mirror routing puzzles (15 handcrafted + procedural infinite levels). |
| **Node Flow** | Idle | Directed graph automation factory with offline progress and prestige multipliers. |
| **Ricochet Dash** | Arcade | 60-second slingshot vector dash with slow-mo aiming and chain combos. |

## Local Development

### Prerequisites
- Node.js 20+ (with npm)

### Commands

```bash
# Install dependencies
npm install

# Start local dev server
npm run dev

# Run unit tests
npm test

# Type-check and build production bundle into dist/
npm run build

# Preview production build locally
npm run preview
```

> **Windows PowerShell note**: If PowerShell blocks `npm.ps1` due to ExecutionPolicy, run `npm.cmd` and `npx.cmd` instead (for example `npm.cmd install`, `npm.cmd test`, `npm.cmd run build`).

## Deploying to Free GitHub Pages

This repository includes a pre-configured GitHub Actions workflow at `.github/workflows/deploy.yml` and relative asset paths (`base: './'`) so it deploys cleanly on both `https://<user>.github.io/<repo>/` and custom domains.

1. **Create a new GitHub repository** (public or private with Pages enabled), without adding a README or `.gitignore`.
2. **Push the `main` branch**:
   ```bash
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
3. **Enable GitHub Pages via GitHub Actions**:
   - Open your repository on GitHub and go to **Settings → Pages**.
   - Under **Build and deployment → Source**, choose **GitHub Actions**.
4. **Watch the deployment**:
   - Open the **Actions** tab. The **Deploy PolyArcade to GitHub Pages** workflow runs `npm ci`, `npm test`, `npm run build`, and publishes `./dist`.
   - Once complete, your live URL appears in the workflow summary and under **Settings → Pages**.
   - You can also re-run deployments manually anytime from the Actions tab using **Run workflow**.
