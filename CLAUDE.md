# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Clone of the arcade game Asteroids in plain HTML5 Canvas and ES6+. No dependencies, package.json, bundler, linter or tests. All game logic lives in `game.js`; `index.html` only provides the 800x600 canvas and loads it as a classic script (not a module), so the game also works from `file://`.

User-facing text (HUD, overlays, README) and code comments are in Spanish; identifiers are in English. Keep that convention.

## Commands

```bash
npx serve .            # serve at http://localhost:3000 (or just open index.html in a browser)
node --check game.js   # syntax check, the only automated verification available
```

Behavior changes have to be verified by playing in the browser. Controls: `←` `→` rotate, `↑` thrust, `Space` shoot and restart after game over, `B` detonate a stored nova bomb.

## Architecture (`game.js`)

- **Loop:** `loop()` calls `update(dt)` then `draw()` on each animation frame. `dt` is in seconds and capped at 0.05, so express speeds and timers per second. The exception is the ship's `DRAG`, applied once per frame and therefore frame-rate dependent.
- **Entities:** `Bullet`, `Asteroid`, `Ship`, `Particle` and `PowerUp` each have `update(dt)` and `draw()`. They are removed by setting `dead = true`, after which `update()` filters the global arrays. `Ship` is a single instance that is `reset()` rather than recreated.
- **State machine:** the global `state` is `'playing'`, `'dead'` (2 s respawn delay) or `'gameover'`. `update()` returns early for the last two, and each advances only some entities (bullets freeze in both, asteroids freeze in `'gameover'`). A new entity type has to be handled in each branch, in `draw()`, and reset in `initGame()` and possibly `nextLevel()`.
- **Collisions:** resolved inside `update()` with center distance (`dist`). Fragments from `split()` go into a temporary array and are appended after the bullet loop, so a new fragment cannot be hit in the frame it appears. Ship collision uses 82% of the asteroid radius and is skipped while `ship.invincible > 0`. An active shield absorbs the hit and grants 1 s of invincibility instead of calling `killShip()`. Distance checks ignore screen wrapping.
- **Asteroid tuning:** `RADII`, `SPEEDS` and `POINTS` are indexed by size 1 (small) to 3 (large); index 0 is a placeholder.
- **Power-ups:** the `POWERUPS` table defines each type (shape, color, duration, draw weight); bullet kills drop them with `POWERUP_CHANCE`. Active effects are seconds left in `ship.effects`, queried with `ship.has(type)`. They are cleared in `killShip()` but survive `ship.reset()`, so they carry over between levels, as do items in the global `powerUps`. The nova bomb is the exception: it has no duration and is stored in `ship.bombs`, which also survives death.
- **Input:** `keys` holds held keys; `pressed(code)` is edge-triggered and consumes the press. A press that is not consumed (for example `Space` during `'dead'`) stays pending until something reads it.

## README

Keep the controls, scoring and power-up tables in `README.md` in sync with `game.js` when changing them.
