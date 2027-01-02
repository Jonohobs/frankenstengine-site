# RTS-FPS

An overhead strategy game and a hero shooter in one battle. Plain ES modules, no build step: serve the repository root and open `/rts/`.

```sh
python3 -m http.server 8000                  # then http://localhost:8000/rts/
node --test rts/tests/*.test.mjs             # rules, movement, abilities, whole battles
```

## How it's put together

| File | Job |
| --- | --- |
| `data.js` | Every number: units, heroes, abilities, map, income |
| `sim.js` | The rules. No graphics or DOM, fixed 30 steps a second, seeded randomness |
| `nav.js` | Pathfinding and crowds (Recast) |
| `view.js` | Drawing (Three.js). Reads the sim, never changes it |
| `command.js` | Commander controls: camera, selecting, orders |
| `soldier.js` | Ground controls, first and third person |
| `hud.js`, `audio.js`, `main.js` | Interface, sound, and the loop that ties it together |

## Roles

The sim knows two roles, and a person or the computer can fill either one:

- a **commander** gives a team orders: `train`, `orderMove`, `orderAttack`, `orderFollow`, `orderStop`
- a **pilot** drives one unit: `possess`, `drive`, `shoot`, `use`, `jump`, `reload`, `release`

Every call names its team or unit, and several pilots can be in one battle. Online play would mean running the sim on a host and sending these calls to it. That isn't built yet.

## Campaign missions

A mission is a file in `missions/` that exports a title, a hero and a `level`: its own obstacles, buildings and extra unit kinds, plus a `mission(sim)` script that places the units, sets objectives and dialogue, and ends the battle with `sim.end(team)`. Add it to `missions/index.js` and it appears on the menu. `mission.js` has the shared pieces; `dead-air.js` is the example. The sim runs missions headless, so they can be tested without a browser.

## Changing the parts

`tools/` rebuilds `vendor/` and `assets/` from published npm packages at pinned versions: `cd rts/tools && npm ci && npm run vendor && npm run assets` (the sounds need ffmpeg). Sources and licences are in `credits.html`.
