# Escalator video

A realistic escalator explainer: Remotion + react-three-fiber + three. Timing is fixed at 5:00 / 9000 frames / 30 fps. Paths are relative to this project folder.

## Layout

- `src/Video.tsx`: the composition root (canvas, lighting, environment, post).
- `src/Main.tsx`, `Others.tsx`, `Inst.tsx`: the geometry and parts.
- `src/timeline.ts`: camera keys and highlight windows.
- `src/look/`: materials, textures, lighting, environment, post-processing.
- `studio.json`: scenes and parts manifest.
- `scripts/`: `render.mjs`, `still.mjs`, `gpu-check.mjs`, `render-lib.mjs` (render tooling: do not change unless asked).

## Rules

- **Determinism:** every frame must be a pure function of `useCurrentFrame()`. No `Date.now()`, `Math.random()` without a fixed seed, rAF loops, or state that accumulates across frames. Renders are split into parallel chunks and resumed, so any frame must render the same in isolation.
- **Timing:** do not move camera keys, highlight windows or scene boundaries in `src/timeline.ts`. That would desync `public/captions/uk.srt`. Scene labels in `studio.json` are boundaries only.
- **Parts:** wrap every pickable mesh in `<Part id="...">` and list it in `studio.json`. Instanced parts carry an `instanceLabel`. The ids must match (`studio.test.ts` enforces it).
- **Look:**
  - Materials come from `src/look/materials.ts`. Reuse its factories, do not create ad-hoc `MeshStandardMaterial`s.
  - Procedural maps are seeded.
  - `quality` (`draft`/`final`) controls shadow map size and post. The Player uses draft and renders use final.
- **Disposal:** shared materials are mounted with `dispose={null}`, which also nulls their own `dispose`. Dispose clones with `disposeMaterial()`, never `material.dispose()`.
- **GPU resources** (PMREM, render targets, composer passes) are created once per renderer and cached. Release them on unmount.
- The look wins over render time.
