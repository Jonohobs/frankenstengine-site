# RTS-FPS

An overhead strategy game and a hero shooter in one battle. Plain ES modules, no build step: serve the repository root and open `/rts/`.

```sh
python3 -m http.server 8000                  # then http://localhost:8000/rts/
node --test rts/tests/*.test.mjs             # rules, movement, abilities, whole battles
```

## How it's put together

| File | Job |
| --- | --- |
| `data.js` | Every number: units, buildings, heroes, abilities, map, scrap heaps, income |
| `sim.js` | The rules. No graphics or DOM, fixed 30 steps a second, seeded randomness |
| `nav.js` | Pathfinding and crowds (Recast). `block` and `clear` change the walkable ground as buildings come and go |
| `view.js` | Drawing (Three.js). Reads the sim, never changes it |
| `command.js` | Commander controls: camera, selecting, orders |
| `soldier.js` | Ground controls, first and third person |
| `hud.js`, `audio.js`, `main.js` | Interface, sound, and the loop that ties it together |

## Roles

The sim knows two roles, and a person or the computer can fill either one:

- a **commander** gives a team orders: `place`, `scrap`, `train`, `cancel`, `setRally`, `setRule`, `orderMove`, `orderAttack`, `orderFollow`, `orderStop`, `orderBuild`, `orderHarvest`
- a **pilot** drives one unit: `possess`, `drive`, `shoot`, `use`, `jump`, `reload`, `release`

Every call names its team or unit, and several pilots can be in one battle. Online play would mean running the sim on a host and sending these calls to it. That isn't built yet.

## Campaign missions

A mission is a file in `missions/` that exports a title, a hero and a `level`: its own obstacles, buildings and extra unit kinds, plus a `mission(sim)` script that places the units, sets objectives and dialogue, and ends the battle with `sim.end(team)`. Add it to `missions/index.js` and it appears on the menu. `mission.js` has the shared pieces; `dead-air.js` is the example. The sim runs missions headless, so they can be tested without a browser.

## Economy and bases

Workers carry scrap from finite heaps to the nearest headquarters or depot. Holding points adds a little more. Workers also put up buildings (`place`) and mend them. Each building trains what its `trains` list says, `needs` names what must stand first, and `feeds` raises the army limit. `TEAMS` in `data.js` says what each side can train and build, so a new side or building is mostly a matter of data plus an entry in `LOOK` in `view.js`.

`setRule(team, share, spot)` is a standing order: units below that share of health leave for the aid post and return once mended. A Spinner within reach hauls lighter ones out on a thread. A direct order overrules it.

## Loot, belts and high ground

Fallen heroes and heavies drop an item (`ITEMS`); a hero picks it up by walking over it, uses it, or pays a courier to run it to a comrade. `lay` puts down a conveyor belt that carries walkers, scrap and loot; explosions wreck it and an enemy hero can turn it round. `PLATEAUS` are flat tops with one ramp: `heightAt` gives the ground height, which the navmesh, line of sight and drawing all use.

## Changing the parts

`tools/` rebuilds `vendor/` and `assets/` from published npm packages at pinned versions: `cd rts/tools && npm ci && npm run vendor && npm run assets` (the sounds need ffmpeg). Sources and licences are in `credits.html`.
