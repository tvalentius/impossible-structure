# Impossible Structure

A browser adaptation of Jun Fujiki's *OLE Coordinate System* (2006), inspired by M. C. Escher and built with Three.js.
Little walkers live in a 3D block world, but they believe the 2D picture: whatever *looks* true from your point of view is true for them.

## Run

```sh
npm install
npm run dev      # open the printed address
npm test         # rules of the engine, no browser needed
npm run build    # static site in dist/ (serve it over http; npm run preview does that)
```

## Deploy

Before the GitHub Actions deployment can run, a repository administrator must enable GitHub Pages:
in **Settings → Pages**, under **Build and deployment**, set **Source** to **GitHub Actions**.
Then rerun the failed deployment from the Actions tab, or run the deploy workflow manually.

## The five rules

| | What you see | What happens |
|---|---|---|
| 1 | Something appears below a falling walker | They land on it |
| 2 | Two paths appear to meet | They are joined |
| 3 | A gap is hidden | There is no gap |
| 4 | A hole is hidden | There is no hole |
| 5 | Something appears above a trampoline | They can jump onto it |

Illusions 1 to 5 show one rule each. "Reveal the trick" turns the camera to show how it is really built.

## Relativity

After Escher's *Relativity*, every walker has their own gravity. Grey Relativity blocks change it: a walker reaching
the edge of one goes round onto its side, and a walker meeting one as a wall goes up it. From there they can walk along the sides
of ordinary blocks too, until they meet an edge or wall that is not grey. Stairs can be climbed from two gravities.
The rules above hold for all of them, with "below" meaning wherever the walker's feet point.

## Controls

- **Block**: click a face to add a block, drag to draw a beam
- **Relativity**: click a block to make it grey or plain again; click or drag on empty space to build grey blocks
- **Cast**: put a walker on a block, or on any side of a grey one
- **Hole**: open or close a hole on any face
- **Trampoline**: add or remove a trampoline on any face, or click empty space for a new block with one
- **Step**: add stairs; click stairs to turn them
- **Delete**: remove a walker, hole or block
- **Rotate**: drag to turn. Right-drag or Shift-drag does this with any tool; arrow keys work too
- **Clear**: start from nothing
- **Dark mode** (or D): invert the colours. Follows the system setting until you choose
- Scroll or pinch to zoom. Keys 1 to 8 pick a tool

The view settles into the isometric angle when released close to it, since that is where most illusions line up.

## Code

- `src/view.js`: orthographic projection
- `src/world.js`: cells, stairs, and the "ports" where walkers enter and leave a cell
- `src/ole.js`: the five rules (visibility, joining, landing)
- `src/walker.js`: walking, falling, jumping
- `src/render.js`: Three.js drawing; leaves out lines where faces appear to continue each other
- `src/scenes.js`: the built-in scenes
- `src/main.js`: tools, input and the main loop

The first four are plain JavaScript with no Three.js, which is what lets the tests run in Node.

## Reference

[OLE Coordinate System on YouTube](https://www.youtube.com/watch?v=4WM7jv7yMro), by Jun Fujiki. This is an independent reimplementation based on that video; no original code or assets are used.
