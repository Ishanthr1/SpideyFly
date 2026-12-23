# How Halyard works

## One frame

`src/main.js` runs each frame in this order:

1. Read input as one small record (`input.js`).
2. Split the frame into steps of 1/120 s or less. Each step moves traffic, cable
   cars and the ferry (`life.js`), then Tern (`body.js`), then the active mode.
3. Pass what the body reported (`throw`, `release`, `land`, `perch` and so on)
   to pose, lines, particles, sound and score.
4. Place the camera (`rigging.js`), pose the skeleton (`motion.js`), draw.

A button's first press counts only in the first step, so results do not depend
on the frame rate.

## The swing

`findAnchor` casts rays up and ahead and scores each hit by height, distance
and how well the arc clears the street. The line is a rope constraint: it can
pull but not push. Anchors sit on walls, but the arc turns about a separate
pivot nearer the middle of the street, so a swing does not drag Tern into the
facade it is tied to. Lines bend round corners. Letting go while rising ahead
of the pivot is a clean release and adds speed.

## The town

`plan.js` lays out Merrow from one seed: blocks, canal, bridges, cranes, tram
towers, and every perch. `solids.js` holds the boxes in a grid for collision
and rays. `town.js` and `facade.js` draw it. Windows and the rooms behind them
are drawn by the facade shader, so a building is a few triangles.

## The courier

`models/tern.mjs` sculpts Tern from distance fields, meshes them, projects
colour slots and weights, and packs the result into `src/tern.bin`. Rigs only
change the palette and a few physics numbers.

The face is a picture. `models/face.py` warps it so the eyes, nose, mouth and
jaw land on the same points of the sculpted head, evens out its lighting and
writes `src/face.webp`. The shader in `hero.js` projects that straight onto the
front of the head and fades to plain skin and beard round the sides. Hair is
built strand by strand in `tern.mjs`.

## Tests

The test build exposes `window.pilot`. With `#capture` in the address its clock
is stopped, and `pilot.run(seconds, input)` plays exact 60 Hz frames.
`test/browser` uses it to fly all six rounds, clear all six waves, bring down
the airship and finish the lessons, using ordinary controls. `release.mjs` runs
the real build with real clicks.
