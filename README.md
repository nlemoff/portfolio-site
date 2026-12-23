# nlemoff.com

My personal site: one 8-bit cross-section of my place in Oakland, from the sky down to a basement with three playable games.

Built with [Astro](https://astro.build) as a static site and deployed to GitHub Pages (`.github/workflows/deploy.yml`) on every push to `main`.

## Run it

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # static output in out/
```

## How it's put together

- `art/`: the pixel-art pipeline (Python 3 with `numpy` and `Pillow`). Every scene, sprite and the page layout are drawn in code from one palette.
  - `build.py` renders all images into `public/house/` and writes `art/layout.json`.
  - `page.py` turns the layout into `src/generated/house.html`, `src/styles/house.css` and `src/scripts/house.js`.
  - `npm run art` runs both. Edit the Python, not the generated files.
- `src/pages/index.astro`: the page shell (meta tags, font) around the generated house.
- `public/games/` contains Time Trial, Aim Trainer, and Ringfall. The basement CRT loads each game as a separate page. The site includes three.js 0.170.0 in `public/games/vendor/` (MIT).

Add `?date=YYYY-MM-DD&time=HH:MM` to the URL to preview seasons and time of day.

## Time Trial

In **Race setup**, select **Mapped** for the short versions of Spa, Monza, and Donington with pit lanes.
The [route data](public/games/racing/assets/courses.js) include map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
The game scales distances and elevations together. Terrain data give an estimate of the road grade.
A lap through the pits does not count.

Select **Legacy** to use the previous routes and their saved ghosts.
Those routes use [OpenLAP](https://github.com/mc12027/OpenLAP-Lap-Time-Simulator) by Michael Chalkiopoulos under [GPL-3.0](public/games/racing/LICENSE-GPL-3.0.txt).
The Michigan layout and vehicle data come from FEBSim by Formula Electric at Berkeley.
The script `art/racing_tracks.py` rebuilds [tracks.js](public/games/racing/tracks.js) for Michigan and the three legacy routes.

The closest arrows give the current pedal cue. Green means accelerate, yellow means coast, and red means brake.
The white bar marks the estimated brake point at your current speed. The apex speed is an estimate in km/h.
With both Assists and Driver aid off, W and S apply gradual pressure. Hold Shift with a pedal key for full travel.

Connect a controller and press a button on it. Select **Controller settings** in the title screen or the pause menu to tune the steering, pedals, vibration, and buttons.
The game reduces the steering angle as the speed rises. The browser saves the settings on that computer. Use Chrome or Edge for a PlayStation controller on Windows.

The game loads the racing lines and vehicle limits from [tables.js](public/games/racing/tables.js) to reduce startup time.
After you change a circuit or the vehicle model, run `node art/racing_tables.mjs` to rebuild the tables.
Run `node --test tests/racing/tables.test.mjs` to check the saved values against the model.

The browser tests use Playwright and Chromium. Run the tests in sequence to limit memory use.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --test --test-concurrency=1 tests/racing/*.test.mjs
```

See the [asset credits](public/games/racing/assets/CREDITS.md) for the sources of the models, textures, and terrain data.
