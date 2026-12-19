# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Auto Spectator Camera is a **client mod** for Planetary Annihilation: TITANS. While the player spectates, it moves the main camera to the most interesting thing in the game and zooms to fit it. The game loads the JS directly at launch: there is no build step or bundler. The mod adds only its own files under `ui/mods/` and shadows no stock file.

The checkout lives in the PA user data directory (`client_mods/Auto-Spectator-Camera`). The game install has its own `CLAUDE.md` covering base-game layout and the UI engine; read it before looking anything up in stock `ui/main/`.

`modinfo.json` declares identifier `com.quitch.qautospectatorcamera-dev` / "Auto Spectator Camera DEV", while the `ui/mods/com.quitch.qautospectatorcamera/` folder, every `coui://` path, and the `localStorage` keys use the identifier without `-dev`. That difference is intentional; do not normalise it.

The default branch is `develop`, and pull requests target it.

## Commands

```sh
npm ci                    # tooling and test libraries; the mod itself has no dependencies
npm run verify            # lint, format check, and tests with an 80% line floor
npm test                  # tests only
npx stylelint "**/*.css"  # CSS lint (config in .stylelintrc.json); not part of verify
npx prettier --write .    # format
```

The tooling needs Node `^22.22.2 || ^24.15.0 || >=26.0.0`: that is stylelint's range, the narrowest in the lockfile. [.nvmrc](.nvmrc) names the version to use. On an older Node, `npm ci` prints `EBADENGINE` warnings and stylelint runs unsupported.

`npm run verify` and stylelint are clean on `develop`, so any error is from the change in hand. Stylelint uses `stylelint-config-standard`, with one change: class names are lower case with `_` or `-` separators (`autocam_button`), to match the stock UI's naming.

`.github/workflows/ci.yml` runs `npm run verify` on pushes to `develop` and `main` and on every pull request; it does not run stylelint. A pull request also gets SonarCloud automatic analysis, which shows no coverage, and CodeQL default setup.

## Testing

[scripts/lib/scene-loader.js](scripts/lib/scene-loader.js) runs each script unchanged as its scene does: each test gets its own global scope with lodash 3.9.3 and knockout 3.5.1 (the versions PA ships). Objects a script builds belong to that scope's realm: pass them through `plain()` before `assert.deepEqual`. The helpers are under `scripts/lib/` because `node --test` runs every `.js` file under `test/`.

- [fake-clock.js](scripts/lib/fake-clock.js) replaces `Date`, `setTimeout`, and `setInterval` in the scope. `advance(ms)` fires the timers in order and lets engine replies settle after each one.
- [live-game.js](scripts/lib/live-game.js) fakes the root scene (`model`, `api.camera`, `api.select`, the world view, the holodecks, `handlers`, `localStorage`) over a small world of units. [panels.js](scripts/lib/panels.js) fakes the two child panels. Each fake names the stock file and line it copies. The `surface` and `air` preset widths and the camera's response to `zoom` are measurements taken in game when the mod was built; the `orbital` and `celestial` widths are placeholders.
- Engine calls answer asynchronously. `engine.hold(name)` keeps the answers until `engine.release(name)`, which is how the tests reach the `epoch`, `cameraToken`, and scan timeout guards.
- The director's state is in its closure, so a test sees only what the game sees: camera and selection calls, `autocam.query_state`, options bar messages, `localStorage`, and the diagnostic log lines.
- Each script catches its own exceptions and logs them, so every test file fails a test after which `scriptErrors()` is not empty.
- Coverage counts only the files a test loads. A new script with no test is left out of the 80% figure, not counted as 0%.

The tests cannot show what the camera looks like or what the engine really sends. Check a behaviour change in game as well: enable the mod, start a local skirmish between AIs, and spectate it.

## Language constraint

The game renders its UI with CEF by default, but the older Coherent backend (Chromium 40) is still selectable, so shipped code must parse there: `var` only, no `let`/`const`, arrow functions, template literals, or `class`. A parse error takes out the whole script. [eslint.config.mjs](eslint.config.mjs) is the authority on "may I use X?": `es-x/restrict-to-es5` forbids everything after ES5, and the whitelist block re-enables only what Chromium 40 shipped. Each rule's comment gives the reason.

`_` is lodash **3.9.3**, and the code depends on v3 signatures that lodash 4 changed: `_.find(list, "id", value)`, `_.findIndex(list, "id", value)`, `_.sum(list, "cost")`, `_.max(list, iteratee)`, and `_.omit(object, predicate)`. `$`, `ko`, `model`, `api`, `loc`, and `handlers` are also globals. Every scene shares one JS scope with stock code and other mods, which is why each file is a single IIFE.

## Architecture

### Three panels, four messages

Each PA scene is a separate panel with its own `model` and `handlers`. `modinfo.json` `scenes` puts one script in each of three panels, and they talk only through `api.Panel.message` / `api.Panel.query`:

| Script                                                                        | Panel                   | Role                                                                                                                                             |
| ----------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [collector.js](ui/mods/com.quitch.qautospectatorcamera/collector.js)          | `live_game_unit_alert`  | Wraps stock `handlers.combat_list` and `handlers.watch_list`, batches for 500 ms, and sends `autocam.events` (`{damage, alerts}`) to the parent. |
| [director.js](ui/mods/com.quitch.qautospectatorcamera/director.js)            | `live_game` (root)      | All the logic: scoring, shot selection, and every camera call.                                                                                   |
| [toggle.js](ui/mods/com.quitch.qautospectatorcamera/toggle.js) + `toggle.css` | `live_game_options_bar` | The on/off button and its tooltip. Sends `autocam.toggle`; receives `autocam.state`.                                                             |

The collector is in `live_game_unit_alert` because the engine delivers `combat_list` and `watch_list` to that panel and not to the root. The director pushes `autocam.state` only when its state changes, so the options bar also asks for it with `autocam.query_state`, retrying each second (up to 15 times) until an answer arrives.

A panel registers its message handlers when it becomes ready, so a new message needs its handler defined at script load in the receiving panel.

### The director pipeline

`director.js` keeps all state in one closure. The `// Combat`, `// Alerts`, `// Unit scan`, `// Shot selection`, `// Camera`, and `// Wiring` comments mark its sections. The tunable constants are all at the top.

1. **Sources offer shots.** `offer(key, fields, time)` writes into `shots`. The key prefix is the shot's kind and the `kind` field of the log: `battle`, `alert`, `project`, `commander`, `first`, `built`, `landing`, `move`. A shot has `planet` (id), `location`, `anchors` (unit ids), `radius`, `score`, `ttl`, `label`, and optionally `critical`.
   - `onDamage` / `scoreCombats`: damage points from the last 12 seconds are clustered by location into battles.
   - `onAlert`: one shot per alert, by watch type (`WATCH`).
   - `scan` / `scanPair` / `processStates`: every 4 seconds, for each living army on each living planet in turn, `getArmyUnits` and then one `getUnitState` for a limited query set (Commanders, the first unit of a spec, the two most expensive new structures, projects, and a sample of 120 mobile combat units).
2. **`candidates(now)` ranks them.** It expires shots by `ttl`, drops shots on dead planets and shots marked `empty`, computes `value` from score, freshness, zone fatigue, and a penalty for changing planet, merges shots on the same subject into the best one, and sorts.
3. **`tick()` decides**, every 500 ms. The same subject as now: `follow()`. Otherwise it cuts when one of four rules holds: `interrupt` (a critical shot), `better`, `variety`, or `gone` (every anchor is dead). Each rule has its own minimum dwell and value ratio.
4. **`cue()` → `locate()` → `show()`.** A cut first asks the engine where the anchors are. No living anchor means no cut, and the shot's `emptyKey` is suppressed for 4 seconds.
5. **While a shot lasts**, `track()` runs each second: `locate()` re-centres on the living anchors, `reframe()` moves or resizes the view, and `engage()` hands tracking to the engine (select the anchors nearest the centroid, `api.camera.track(true)`, clear the selection). When the engine refuses the selection, or the spectator has a selection of their own, the mod's own `lookAt` re-centring stays in charge.
6. **Zoom is a closed loop.** `fit()` / `frame()` measure the view width with `raycastTerrain`, then step `api.camera.zoom` until two measures agree and the width is within tolerance. `zoomGoal` holds the hysteresis: widen when the subject does not fit, and return to the resting width only when the view is far wider than needed.

### Invariants that are easy to break

- **Battle shots have no stable key.** `scoreCombats` deletes and rebuilds every `battle:<index>` shot each tick. Continuity comes from `sameSubject` (shared anchors, or nearby on the same planet) and from `emptyKey`, which keys a battle by zone instead.
- **`current` is a copy, not an entry in `shots`.** `candidates` clones each shot, and `follow()` patches selected fields from the newest matching candidate into `current`. A new shot field that must stay fresh has to be added to the `_.pick` list in `follow()`.
- **Every camera call from the mod goes through `direct()`.** The stock `api.camera` commands in `CAMERA_COMMANDS` are wrapped: a call made while `directing` is false and the main holodeck is focused counts as the viewer taking the camera, and starts the 20 second hold. `direct()` also focuses the main holodeck for the call and restores the previous focus, because a camera command acts on the focused holodeck.
- **Every async callback checks that it is still wanted.** Engine calls resolve later, after the shot, the scan, or the replay position may have changed. The guards are `shot !== current` (tracking), `cameraToken` (zoom loop), `epoch` (replay seek, see `rebase`), and `started !== scanStarted` (a scan that timed out and was restarted).
- **`warm` stops the first scan announcing everything.** While it is false the scan records what exists and offers no milestone, construction, project, or landing shot. It is false at load, after 30 seconds without a finished scan, and after `rebase()`.
- **`active()` is the single gate** for whether the mod may act: enabled, spectating, the game not over, and either a replay or the time controls closed.
- **A replay sends no combat or alert data.** There the shots come from the scan alone. `watchTime` (from the wrapped `handlers.time`) detects a skip, a drag of the time bar, or a change of playback direction, and calls `rebase()` to clear the scan's memory.

### Ids and indexes

- `api.camera.lookAt` takes a planet **id**; `worldView.getArmyUnits(army, planet)` takes a planet **index**. Combat and alert payloads carry ids, and shots store ids. `planets()` returns the living entries of `model.planetListState().planets`, which hold both (`id`, `index`), and leaves out the sun, which has no id.
- A combat entry's `army_idx` is an index into `model.players()`. An alert's `army_id` is a player id; `armyIndexFromId` converts it.
- `getUnitState` returns an entry without `pos` for a dead or unknown unit, so `pos` present is the test for alive.
- `lookAt` without a `zoom` key resets the zoom to the last named preset. Pass `zoom: "current"` to keep the fine zoom.

### Tooltip text

The stock `tooltip:` binding runs `loc()` on its text and renders the result as HTML, and `loc()` turns PA style codes such as `[strong]` into markup. Player and unit names reach the tooltip, so `toggle.js` applies `_.escape` and also replaces `[`. All the mod's own strings are English, with no `!LOC:` prefix.

## Keeping the README true

[README.md](README.md) is the player-facing description and restates behaviour as numbers: the 20 second manual hold, the 6 and 22 second dwell limits, the 480 m resting width, the 600 m maximum, battles at 450 m or wider, the 4,000 metal project threshold, and the 12 second battle window. 480 m is `HOME_VIEW_WIDTH`, 600 m is `MAX_VIEW_WIDTH`, and 450 m is derived: `MIN_BATTLE_RADIUS` times `VIEW_WIDTH_PER_RADIUS`. It also documents every field of the diagnostic log lines written by `record()`. Change the README in the same commit as a constant or a log field it names. The tests assert these numbers and every log field the README names, so such a change also fails a test until the test changes with it. The 480 m resting width is the exception: the tests check it only to within 15%, so a small change to `HOME_VIEW_WIDTH` still passes.

## Testing in game

- **Diagnostics:** `localStorage["com.quitch.qautospectatorcamera.log"] = "true"` makes `record()` write `Auto Spectator Camera: {json}` lines to the client log. The key is read once, at scene load.
- **Observing decisions:** the director's state is not reachable from outside the closure. From the root panel, wrap `handlers["autocam.events"]`, `api.camera.lookAt` / `track`, and `api.select.unitsById` / `empty` to see what it does. `model.autocamTooltip()` in the options bar panel gives the current subject.
- **Injecting an alert:** call the root `handlers["autocam.events"]` with `{damage: [], alerts: [{type, id, spec, army: <player id>, planet: <planet id>, location: [x, y, z]}]}`.
- **Engine tracking needs real mouse input.** The engine refuses unit selection unless the mouse has recently moved over the game window. The exact rule is not known, and the ability can lapse again in an unattended window. A client driven without a mouse exercises only the fallback tracking. Do not assume which path ran: read the `engine` field of a `shot` log line's `left` object.
- Check a behaviour change on both UI backends (`--ui-backend=coherent` selects the old one) while Coherent remains selectable. Use a separate profile (`--userdatadir`) for the Coherent run: alternating backends on one profile breaks the game's storage migration.
