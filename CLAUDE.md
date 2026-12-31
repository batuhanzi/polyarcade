# PolyArcade / CalcDesk

A 20-game browser arcade (7 genres; Arcade has four games, Quiz one, the others three) behind **CalcDesk**, a working calculator site. Vite, strict TypeScript, vanilla DOM / Canvas 2D, Vitest, Playwright. `matter-js` is the only runtime dependency and is used only by `geo-merge`.

## Commands

```bash
npm run dev          # dev server
npm test             # unit tests (pure rules, storage, calculator)
npm run test:e2e     # browser tests; builds first. First time: npx playwright install chromium
npm run build        # type-check + production build
```

On Windows PowerShell, use `npm.cmd` / `npx.cmd` if the execution policy blocks the scripts.

Every push to `main` deploys to GitHub Pages (`deploy.yml`). Pull requests run `ci.yml`. Keep `package-lock.json` tracked (`npm ci`) and `base: './'` in `vite.config.ts`.

## Layout

| Path | Role |
|---|---|
| `src/main.ts` | Lock/unlock, in-memory routing, lazy arcade mount |
| `src/ui/stage.ts` | Hosts a game: pause, restart, popovers, HUD, resize |
| `src/ui/portal.ts` | Games page: search, full list with filters, and the place to return to after a game |
| `src/ui/home.ts`, `src/core/news.ts` | Above the list: banner, rows and the What's New list; the news itself and its labels |
| `src/ui/calculator.ts`, `calculator-engine.ts`, `calc-tools.ts` | CalcDesk UI and its pure logic |
| `src/core/` | Types, game registry, storage, audio, theme, loop, fx, canvas |
| `src/core/board/` | Shared by the Board games: layout and move list, New Game card, Web Worker runner |
| `src/games/<id>/` | `index.ts` (UI/input), pure rules modules, scoped `style.css`, `__tests__/` |
| `src/games/flag-guess/flags/` | Flag images from flag-icons, unchanged; keep its licence in `public/licenses/` |
| `e2e/` | Browser tests |

## Game contract (`src/core/types.ts`)

Each game exports `createGame(ctx): GameInstance`.

- `pause(reason)` is idempotent and tracks the shell's pause separately from in-game modals. `'user'` is a manual pause; `'away'` means the app was locked. `pause('away')` can arrive while already paused by a header popover.
- `restart()`: the shell calls `resume()` first if the game was paused. If a game restarts itself, it must not leave its own paused flag set.
- R triggers `restart()` directly. If that would discard a run the player can't get back, the game must ask first; pressing R again must not confirm.
- `losesRun(action)` (optional) returns true if a restart or leaving would discard such a run. The shell then pauses the game and asks, for R, the header and pause buttons, Back and the switcher. A game with its own restart prompt answers true only for `'leave'`. A game's own "new run" button calls `ctx.requestRestart()`.
- `onEscape()` (optional) closes an open prompt or selection and returns true; otherwise Esc pauses.
- `destroy()` stops loops and timers, removes window/document listeners and clears the DOM.
- `onScoreUpdate` is live HUD only; `submitScore` persists a best and respects `lowerIsBetter`.
- `showBest(n)` replaces the header's best for a game whose modes have their own; `describeBest` in the registry does the same for the games page. `getBest()` reads the stored best.
- Never call `loop.stop()` then `loop.start()` inside the loop's own tick: it schedules two frame chains and doubles the speed.

**Idle games:** locked time is credited on resume (or next open), capped at 8 hours. A manual pause earns nothing. While away, `savedAtMs` must stay at the moment of locking so closing the tab does not lose the time.

Their `__tests__/pacing.test.ts` plays the economy and checks that the first reset takes about 10 minutes and every later one longer. Run it after any price or bonus change. A change that makes old progress worthless needs a new `STATE_VERSION` in the engine and a new tag in `storage.resetGamesOnce` (`main.ts`), which clears saves and bests. Ask the owner first.

## Cover invariants: do not break

1. The tab title is always `CalcDesk — Online Calculator & Unit Tools`. No game or portal titles, no URL hashes. `#arcade-layer` has no children until the first unlock.
2. Only a standalone `1337` then `=` / Enter unlocks. `1000 + 337 =` never does, including a repeated `=`. `1337` never reaches the history.
3. While locked, the capture-phase `keydown`/`keyup` handlers in `calculator.ts` stop every event from reaching games. Inputs and non-Standard tabs still type normally.
4. Hide the locked arcade with `visibility: hidden` + `inert`, never `display: none`, which would collapse canvases to 1×1 through `ResizeObserver`.
5. Tab hide, window blur, Alt+C and the calculator icon lock instantly: calculator reset, audio cut without changing the mute setting, game paused. Unlocking returns to the game's pause overlay.

## Rules for game code

- No external URLs at runtime: no CDNs, fonts or analytics.
- No hardcoded black/white hex; use `ctx.getTheme()` or CSS variables. Check both themes.
- No `globalCompositeOperation = 'lighter'`, per-frame `shadowBlur`, `backdrop-filter`, or `Matter.Runner`. For HUDs use `var(--hud-surface)` and `var(--hud-shadow)`.
- HUD wrappers use `pointer-events: none`; the interactive parts use `auto` and stop `pointerdown` propagation.
- Stage z-index: header 50, popover backdrop 45, pause overlay 40. Esc closes a popover before it toggles pause.
- Buttons call `.blur()` on click so Space/Enter does not re-trigger them. A button that still has focus was reached with Tab: the shell and calculator let Space/Enter press it natively. Calculator keys keep focus after a keyboard press.
- Support phones from 360px wide: every button must be reachable. A scrollable area needs `touch-action: pan-y`, because `.stage-container` sets `none`.
- On a phone held sideways (`@media (max-height: 480px) and (min-aspect-ratio: 3/2)`, or `isSidewaysPhone()` from `src/core/viewport.ts`; keep the two in step) panels stand left and right of the board, never above and below it.
- Phone fonts are often wider than yours: call `widenText(page)` (`e2e/helpers.ts`) in tests that check whether a phone layout fits.
- `touchControls` in the registry, and hints chosen with `isTouch()`, must not mention keys, clicks or hover.
- `rules` in the registry (optional) shows once before the first game and in the controls card.
- A game with one best score must be equally hard on every screen: use a fixed world and scale the drawing (`updateView` in Ricochet Dash and Orbit Swarm), never the canvas size, for speeds, counts or spawn distances.
- Where a mouse gets a hover preview, the first touch tap previews and the second acts (Tile Tactics, Grid Duel).
- Micro Ledger fits without scrolling on desktop.
- Car Park must give the same result for the same keys: fixed steps, no chance. `solutions.ts` holds a hit-free drive for each of the 60 levels and a test replays them. After changing a level or the driving, find new drives with `__tests__/solve.ts` and update `targets.ts`.

## Languages

The arcade is in English or Turkish (`src/core/i18n.ts`); the calculator cover is always English. English is the source text and the key: `t('Got It')`, with values as `t('Level {n}', { n })`. A text without a Turkish version does not compile.

- Shared texts are in `src/core/texts.ts`, the game list in `src/core/registry-tr.ts` (a test compares it with `registry.ts`).
- `genre` in the registry stays the English key; show `t(genre)`. Use `localizeGame(meta)` for anything shown from the registry.
- Made-up game names stay English; real ones are translated (Chess is Satranç).
- Use `formatInteger` for thousands, and `toLocaleUpperCase(getLang())`, never `toUpperCase()`, for shown text: Turkish i becomes İ.
- Turkish texts address the player as "sen". Phone tests should also run in Turkish, which is often longer.

## Adding a game

1. Create `src/games/<id>/` with `index.ts`, pure rules modules with tests, and a `style.css` using a unique class prefix.
2. Register it in `src/core/registry.ts` and update the counts in `registry.test.ts`.
3. Add a probe in `e2e/restart.e2e.ts` (a test fails until you do).
4. Add a line for it at the top of `src/core/news.ts`. Do the same for every change players would notice; mark big ones `big` for the banner.
5. Run all three checks, then try unlock → play → Alt+C → unlock → resume in both themes.
