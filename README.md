# SpideyFly

**Halyard** is a line-swinging game that runs in a browser. You are Tern, a
courier in the harbour town of Merrow, with a winch on each arm. Throw a line
at anything taller than you, ride the arc down, and let go on the way up.

Tern, Merrow and the Magpies are original. The game is not connected with any
film, comic or game character.

## Play

```bash
npm run setup
```

```bash
npm start
```

Then open <http://localhost:4173>. `dist/Halyard.html` is the whole game in one
file. It also works when opened straight from disk, with no network.

It needs WebGL 2 and Node 20 or later to build.

## Modes

- **Free line.** The whole town, no clock, 24 lanterns to find.
- **Parcel post.** Six timed rounds through hoops, with medals.
- **Magpie watch.** Six waves of thieving drones, then their airship.
- **Learn the ropes.** Eight short lessons.

Every clean release, trick, wall run and near miss hoists a signal flag. Land
to bank the hoist. Tangle a trick or fall in the water and you lose it.
Lanterns, medals and waves earn marks, which open six rigs.

## Controls

| | Keyboard and mouse | Gamepad |
| --- | --- | --- |
| Steer | `W` `A` `S` `D` | Left stick |
| Hold a line, sprint on foot | `Shift` (left mouse also holds a line) | RT |
| Jump, leap off a line, kick off a wall | `Space`, hold for a bigger one | A |
| Hook the white diamond | `E` or right mouse | X or LT |
| Catapult off a perch | `Space` on arrival | A |
| Pull on two lines | `Q` | RB |
| Dive | `C` | B |
| Trick | `F` and a direction | Y |
| Back to a roof | `R` | |
| Hour, weather | `N`, `O` | |
| Hide display, mute, manual, pause | `V`, `M`, `H`, `P` | Start |

Phones and tablets get a stick and buttons.

## Work on it

| Command | What it does |
| --- | --- |
| `npm run build` | Builds `dist/Halyard.html` |
| `npm run model` | Rebuilds the courier, `src/tern.bin` |
| `python3 models/face.py picture.jpg` | Refits the picture on the courier's face, `src/face.webp` |
| `npm test` | Physics, routes and scoring, in Node |
| `npm run test:browser` | Also plays every mode in Chromium. Needs Playwright |

`docs/HOW_IT_WORKS.md` explains the swing, the town and the tests.

## Credits

The engineering follows **AEGIS by Mnilax**:
[github.com/Mnilax/aegis](https://github.com/Mnilax/aegis) ·
[x.com/mnilax](https://x.com/mnilax). See [CREDITS.md](CREDITS.md) for what was
followed, and for three.js and the fonts. Halyard's own code is
[MIT](LICENSE).
