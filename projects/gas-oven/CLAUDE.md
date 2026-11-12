# Project instructions

A Remotion + react-three-fiber video, edited through Studio. Paths are relative to this project folder.

- `src/Video.tsx`: the composition root (canvas, camera rig, lights, audio, captions). Add geometry as components rendered inside the `<StudioProvider>` in the canvas.
- `studio.json`: scenes, parts, camera and captions manifest. Keep it valid and in sync with the code.
- `audio-tracks.json`: Studio's audio timeline. Audio files live in `public/audio/`, images in `public/images/` (use `staticFile("audio/x.mp3")`).
- `scripts/` and `package.json`: render tooling. Do not change them unless asked.

## Rules

- **Determinism:** every frame must be a pure function of `useCurrentFrame()`. No `Date.now()`, no `Math.random()` without a fixed seed, no rAF loops, no state that accumulates across frames. Renders are split into chunks, so any frame must render the same in isolation.
- **Parts:** wrap every pickable mesh in `<Part id="...">` (from `@studio/contract`) and list it in `studio.json` `parts`. Instanced parts carry an `instanceLabel`. Never rename or remove a part id unless asked.
- **Timing:** do not move scene boundaries (`studio.json` scenes), camera keys or highlight windows unless asked.
- **Materials:** there is no shared material library yet. Create materials once at module level or with `useMemo`, and dispose clones you create.
- **Captions:** `public/captions/<lang>.srt`, listed in `studio.json` `captions.languages`.
- Edit only inside this folder. `npm run typecheck` must pass.
