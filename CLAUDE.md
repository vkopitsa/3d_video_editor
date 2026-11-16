# CLAUDE.md

Guidance for Claude (and other coding agents) working in this repo. Read `README.md` for setup and commands;
the full design is in `docs/superpowers/specs/2026-11-11-studio-and-realistic-escalator-design.md`.

## Layout

npm workspaces monorepo (Node 22+, React 18, three 0.187, R3F 8, Remotion 4.0.542):

- `packages/contract` (`@studio/contract`): the interface between a video project and Studio:
  `SceneDef`, `PartInfo`, `StudioManifest`, `PickEvent`, `StudioInputProps`, `validateManifest`,
  `StudioProvider`, `<Part id>`, `makePickHandler`. Change it with care; both sides depend on it.
- `projects/escalator`: the video.
  - `src/Video.tsx`: the composition root (canvas, lighting, environment, post).
  - `src/Main.tsx`, `Others.tsx`, `Inst.tsx`: the geometry and parts.
  - `src/timeline.ts`: camera keys and highlight windows.
  - `src/look/`: materials, textures, lighting, environment, post-processing.
  - `studio.json`: scenes and parts manifest.
  - `scripts/`: `render.mjs`, `still.mjs`, `gpu-check.mjs`, `render-lib.mjs`.
- `studio/`: the editor.
  - `server/`: Express + ws, auth, agent bridge, permissions, git undo, render manager.
    - `projectHost.ts`: `ProjectHost` owns the open project's state (`ProjectContext`: dir, session, render manager,
      preview). Routes and the WebSocket get it from `host.current()`, never from a captured `projectDir`.
    - `projects.ts`: project list, new project from the template, live-render-lock scan.
    - `assets.ts`, `attachments.ts`, `lfs.ts`: `public/` assets (paths, limits), in-memory chat attachments, `git lfs` check.
  - `src/`: the editor UI (`menu/`, `assets/`, `chat/`, `projects/`, ...).
  - `preview/` + `vite.preview.config.ts`: the sandboxed preview app. `preview/static-base.ts` must stay the first
    import in `preview/main.tsx`: it sets `remotion_staticBase` before any project code evaluates.
  - `templates/empty/`: the new-project template. It is not a workspace; its files are copied, never imported. Its
    `scripts/` are copies of escalator's `render.mjs`, `still.mjs`, `gpu-check.mjs` and `render-lib.mjs`: keep them
    in sync by hand when those change.
  - `scripts/`: headless verify scripts.
- `escalator-src/`: the original, pre-realism source. Reference only; do not edit.

## Commands

```sh
npm test                 # vitest, all workspaces
npm run typecheck        # tsc --noEmit in every workspace
npm run dev              # start Studio (prints a token URL)
cd projects/escalator && npm run still -- --frame=N --out=out/x.png
cd projects/escalator && npm run render -- [--frames=a-b] [--quality=draft|final] [--out=renders/x.mp4]
```

Run `npm test` and `npm run typecheck` before every commit. Renders and stills need the NVIDIA GPU, via Chrome
with Vulkan ANGLE. A full render occupies the GPU for about 13 minutes, so do not start one casually.

## Rules for the video (projects/escalator)

- **Determinism:** every frame must be a pure function of `useCurrentFrame()`. No `Date.now()`,
  `Math.random()` without a fixed seed, rAF loops, or state that accumulates across frames. Renders are split
  into parallel chunks and resumed, so any frame must render the same in isolation.
- **Timing is fixed at 5:00 / 9000 frames / 30 fps.** Do not move camera keys, highlight windows or scene
  boundaries in `timeline.ts`. That would desync `public/captions/uk.srt`. Scene labels in `studio.json` are
  boundaries only.
- **Camera distance (zoom) lives in the Studio timeline:** `studio.json` `camera.keys`, `{ "frame": N, "distance": D }`.
  - `distance` multiplies the camera's offset from its look-at target (1 = as keyed, <1 closer, >1 further). Range
    0.5 to 3, linear between keys, held after the last key. `heightOffset` and `fov` key the same way.
  - Shot composition (position, look-at, `ARC` dolly offsets) stays in `src/timeline.ts`. Don't edit it just to zoom.
  - The user edits this track by hand: change only the requested range, keep formatting, never move their key frames.
  - Key frame = `round(seconds * 30)`, on scene boundaries and cue starts. Hold the value inside a shot (add hold keys
    at scene boundaries, or every scene between two distant keys slowly zooms). Keep adjacent changes moderate; big
    jumps only on purpose (payoff).
  - Large values can push the camera through geometry: render a draft still per new key and mid-span, check for
    clipping, delete the stills. Keys must stay sorted and unique. Say you did not watch the motion and ask the user
    to scrub the timeline.
- **Story skeleton:** each scene in `studio.json` may carry `role` (`hook`, `setup`, `progress`, `payoff`), `purpose` and
  `energy` (`peak`, `valley`). They are metadata and never move timing. `storyWarnings` in `packages/contract/src/story.ts`
  checks the structure; Studio shows it in the Story tab, as a band on the timeline and in the agent's `scenes` context.
  Set all three on every scene of a new or re-cut video (see the `youtube-video` skill).
- **Parts:** wrap every pickable mesh in `<Part id="...">` and list it in `studio.json`. Instanced parts carry
  an `instanceLabel`. `validateManifest` and `studio.test.ts` enforce that the ids match.
- **Look:**
  - Materials come from `look/materials.ts`. Reuse its factories, don't create ad-hoc `MeshStandardMaterial`s.
  - Procedural maps are seeded.
  - `quality` (`draft`/`final`) controls shadow map size and post. The Player uses draft and renders use
    final.
- **Disposal:** shared materials are mounted with `dispose={null}`, which also nulls their own `dispose`.
  Dispose clones with `disposeMaterial()` (which calls `Material.prototype.dispose`), never
  `material.dispose()`.
- **GPU resources** (PMREM, render targets, composer passes) are created once per renderer and cached. Release
  them on unmount.
- The look wins over render time. Render time only needs to beat 1h45m.

## Rules for Studio

- **Security is load-bearing.** Project code (what the agent edits) runs only in the preview iframe:
  - It is on a separate port, under a per-start secret path, with `sandbox="allow-scripts"`, and is bridged
    via `postMessage`.
  - Never load project modules into the Studio page or the Studio Node process. Read `studio.json` and the
    SRT as files.
- **Permissions** (`server/permissions.ts`):
  - Only `npm run typecheck` and the strict read-only Bash allowlist run without approval.
  - Installs, `npm test`, `npm run still`, edits to `package.json` / `scripts/`, `.git` paths, and anything
    outside the project need approval.
  - Do not widen this without the user's explicit OK, and add tests for every rule change.
- The Render and Still buttons run the hardcoded `render` / `still` scripts. Studio output goes to
  `renders/studio-*.mp4`, and Studio respects `renders/.render.lock` (`{pid, out, startedAt}`), which is
  written by `render.mjs`.
- The render and still stdout protocol is `PROGRESS n/m`, then `DONE <path>` or `FAILED <reason>`. Keep it
  stable, because Studio parses it.
- Only one agent turn or render runs at a time, in any project. Busy also blocks switching, creating or closing
  projects and asset changes (see `ProjectHost.busyReason`). Undo is `git revert` of commits that carry a
  `Studio-Turn:` trailer.
- **Skills:** Studio has two skill scopes, each `.studio/skills/<name>/SKILL.md` with its state in `.studio/skills.json`:
  - **Project:** `projects/<name>/.studio/skills/`, for one video only.
  - **Global:** the repo-root `.studio/skills/`, shared by every project (`?scope=global` on `/api/skills*`).

  The Skills panel and the agent prompt merge both, global first. A project skill hides a global skill with the same
  name, even when the project skill is disabled. A skill created via Studio chat goes in the project scope: the agent
  may write exactly that path, with approval, and the rest of `.studio/` stays denied. Global skills are added only
  from the Skills panel or by hand. Never put Studio skills in `.claude/skills`; that root folder holds skills for
  Claude Code working on this repo. `.gitignore` ignores `.studio/` except `skills/` and `skills.json`, so skills get
  committed while chats and `mcp.json` stay local.
- Per-project state lives in `ProjectHost`. Switching is exclusive and refused while busy, so nothing is left
  half on one project and half on another.

## Git

- Keep full history: no history rewrites or force-pushes.
- Commit in small logical commits, with tests and typecheck green.
- `renders/`, `out/`, `*.mp4` and `.superpowers/` are gitignored. Don't commit videos or scratch output.
- Asset and new-project commits carry no `Studio-Turn:` trailer. Asset commits need `git lfs` (`.gitattributes`
  tracks `projects/*/public/audio/**` and `images/**`); without it, the asset is saved but not committed.
