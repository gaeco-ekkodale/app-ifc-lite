# viewer-embed: camera controls dead - HUD overlay swallows pointer events (missing `.pointer-events-none` fallback)

**Version:** `main` at `828740c6b05b9ebcbe0db25619a324c7abc00f11` (`@ifc-lite/viewer-embed` 1.15.28, built from source with `pnpm build:embed`, prebuilt `@ifc-lite/wasm` 12.2.0).

## What happens

In the embed viewer (`/v1`), orbit, pan and zoom do nothing. Models load and `SELECT_BY_GUID` / `FIT_TO_VIEW` work, but mouse drag and the wheel do not move the camera, and no `CAMERA_CHANGED` event is emitted.

## Cause

`document.elementFromPoint()` over the canvas returns the HUD container, not the canvas:

```
DIV.pointer-events-none absolute inset-0 z-(--z-hud)   (data-testid="viewport-hud", pointer-events: auto)
```

`apps/viewer/src/components/viewport-ui/hud/ViewportHud.tsx:99` renders this full-size container with `pointer-events-none`. The embed bundle does not include Tailwind. Its fallback utilities in `apps/viewer-embed/index.html` cover `relative`, `absolute`, `inset-0`, `w-full`, `h-full`, `block`, `hidden`, `flex`, `items-center`, `justify-center` and `overflow-hidden`, but not `pointer-events-none` or `pointer-events-auto`. The overlay therefore keeps `pointer-events: auto` and catches every pointer and wheel event meant for the canvas (`useMouseControls` listens on the canvas).

## Reproduce

1. `pnpm build:embed` and serve `apps/viewer-embed/dist`.
2. Embed it with `@ifc-lite/embed-sdk` and `ADD_MODEL` any IFC.
3. Drag on the model or scroll: the camera does not move. In devtools, `document.elementFromPoint(x, y)` over the canvas returns `[data-testid="viewport-hud"]`.

## Fix

Add the two utilities to the fallback block in `apps/viewer-embed/index.html`:

```css
.pointer-events-none { pointer-events: none; }
.pointer-events-auto { pointer-events: auto; }
```

We verified this by injecting exactly these two rules into the served page: hit testing reaches the canvas again, drag orbits, the wheel zooms and `CAMERA_CHANGED` fires. It may also be worth checking the other utilities the shared `Viewport`/HUD tree now uses against the fallback list, or adding a test that renders the embed without Tailwind.

Thanks for IFClite and the embed protocol, they work very well otherwise.
