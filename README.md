# Auto Spectator Camera

A client mod for Planetary Annihilation: TITANS that moves the spectator camera to the most interesting thing happening in the game, and zooms to fit it.

## Use

The mod is active whenever you spectate. A camera button in the options bar (bottom right) turns it on and off; its tooltip names what the camera is watching. The choice is remembered.

Click, scroll, or press a key in the game view to take the camera yourself. The mod waits 20 seconds after your last input, then resumes.

## Picture in picture

A second button in the options bar makes the mod use the picture-in-picture view. When it is on, that view shows the best subject that the main view is not showing, about 250 m across. It is off to start with, and the choice is remembered.

The mod leaves the picture-in-picture view alone while the game's own mirror or alert mode is using it.

## What it watches

Each candidate shot gets a score. The camera stays on a shot for at least 6 seconds, moves when something scores clearly higher, and moves on after 22 seconds if anything comparable is available. Each shot is tied to the units it shows, and is dropped when none are left alive. The camera follows them with the game's own unit tracking when it can, and otherwise re-centres on them every second. Subjects in orbit are shown from orbital zoom.

Zoom changes are kept rare. On the ground the view rests at about 480 m across. It widens, up to 600 m, when a subject does not fit, and it never tightens while a shot lasts. It returns to the resting width only when a new subject needs less than half of the current view. Battles are framed at 450 m or wider.

- **Battles:** places where units are taking damage, scored by the metal lost in the last 12 seconds. A Commander or Titan in the fight scores higher, and a Commander at low health can interrupt the current shot.
- **Alerts:** Commander and Titan damage, deaths, arrivals on another planet, launches, and armed nuclear launchers.
- **Milestones:** an army's first unit of each type, and its first landing on another planet.
- **Big projects:** Titans and structures that cost 4,000 metal or more, while they are built and when they complete.
- **Armies on the move:** groups of combat units travelling together.
- **Construction and Commanders:** new structures, and each Commander as a fallback when nothing else is happening.

## Diagnostics

To record what the camera does, run this once in any scene of the game's debugger, then start a game:

```js
localStorage.setItem("com.quitch.qautospectatorcamera.log", "true");
```

The client log (`log/PA-<date>.txt`) then gets one line per event, each starting `Auto Spectator Camera: ` followed by JSON. Every line carries `sim` (game time in seconds) and `speed` (sim speed).

- **`shot`:** the camera chose a new subject. `kind`, `label`, `value`, `planet`, `radius`, and `orbit` describe it. `left` describes the shot it replaced: its `kind`, `seconds` on screen, and what share of all damage dealt during it was in frame (`seen`) or within 320 m of the target (`nearby`), in percent, whether its units had all died (`lost`), and whether the game's unit tracking was used (`engine`).
- **`pip`:** the picture-in-picture view chose a new subject. `kind`, `label`, and `value` describe it.
- **`release`:** the camera was handed back (manual control, game over, or turned off).
- **`zoom`:** the framing finished. `fit` is false when the wanted width was not reached, and `changed` is true when the zoom had to move.
- **`scan`:** every 30 seconds, how long a unit scan took (`ms`), how many units it listed, how many it queried, and how many pairs of an army and a planet it covered (`pairs`).

Set the key to `"false"` to stop.

## Limits

- The game's unit tracking only works after the mouse has moved over the game window at least once since the game was launched. Until then the mod uses its own, slightly less smooth, tracking.
- Text is English only.
- Positions of units far from the camera update slowly, so an army on the move can take up to 30 seconds to be noticed.
- In a replay the game sends no combat or alert data, so the camera shows no battles and no alerts there. It still follows Commanders, milestones, big projects, armies on the move, and construction.
- Not tested in games joined after a defeat.
