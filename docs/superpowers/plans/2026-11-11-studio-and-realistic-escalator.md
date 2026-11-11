# Studio + Realistic Escalator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local, browser-based video editor ("Studio") where clicking a 3D part, a scene clip or a time range adds tags to a chat, and Claude edits the Remotion + Three.js project. Then use it to make the escalator explainer realistic and render it on the GPU.

**Architecture:**
- An npm-workspaces monorepo with three pieces:
  - `packages/contract`: shared types and the `<Part>` wrapper.
  - `projects/escalator`: the Remotion composition. It describes itself through `studio.json` (scenes + parts) and accepts `StudioInputProps`.
  - `studio`: a Vite + React UI embedding `@remotion/player`, plus a Node server for the Claude agent, git undo and renders.
- Code is the single source of truth. Studio only reads it and asks Claude to edit it.

**Tech Stack:** Remotion 4.0.x, @remotion/three, @remotion/player, three 0.187, R3F 8, drei 9, @react-three/postprocessing 2, React 18, Vite, Express + ws, tsx, vitest, @anthropic-ai/claude-agent-sdk, ffmpeg (h264_nvenc).

**Spec:** `docs/superpowers/specs/2026-11-11-studio-and-realistic-escalator-design.md` (read it before any task).

## Global Constraints
- Composition: id `Escalator`, 1920×1080, 30 fps, 9000 frames (5:00). Camera keys and highlight windows stay at their absolute seconds.
- Every frame is a pure function of the frame number: no `Date.now`, no `Math.random` (use a seeded PRNG), no physics stepping, no `useFrame` accumulation.
- Stay on R3F v8 / React 18 / `@types/react` 18.
- Async assets load under `delayRender`/`continueRender`. The HDRI is a local file in `projects/escalator/public/`.
- Final renders use the NVIDIA GPU (never `swangle`/SwiftShader). Encode with `h264_nvenc`.
- If realism and render time conflict, the look wins. Render time only has to beat 1h45m.
- Part ids are stable: never renamed or removed unless the user asks.
- Nothing escalator-specific inside `studio/` or `packages/contract`.
- Git: each dev works in their own worktree/branch (`dev1/studio`, `dev2/escalator`), commits often, and never commits `node_modules`, renders or `.superpowers/`. Commit messages end with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  ```

## Review Focus
1. **Clicking empty background** in the preview adds no tag and throws nothing. Clicking a nested part tags only the innermost part. Owner: S4.
2. **A Claude edit that breaks compilation:** the preview shows the error, the playhead position is kept, and "Go back to before this" restores a working state. Owner: S1 (frame restore) + S3 (undo after failed turn).
3. **Undo after the user hand-edited the same file:** `git revert` conflicts. The revert must be aborted and the conflict reported in chat. Never `reset --hard`, never lose user edits. Owner: S2.
4. **Sending a request while a turn or render is running:** the request is rejected with a visible "busy" message, not run concurrently. A render cannot start during an agent turn. Owner: S3 + S5.
5. **A render failing mid-way** (chunk crash, GPU unavailable): the run reports failure with the log tail, does not print `DONE`, and leaves completed chunks for resume. Owner: E2.

---

## Task T0 (manager): Workspace + contract package
Done by the manager on `main` before dev1/dev2 start. Both devs consume its Interfaces.

**Files:**
- Create: `package.json` (root, `"private": true`, `"workspaces": ["packages/*", "projects/*", "studio"]`)
- Create: `packages/contract/package.json` (name `@studio/contract`, `main: src/index.ts`; peer deps react 18, @react-three/fiber 8, three)
- Create: `packages/contract/src/index.ts`, `packages/contract/src/Part.tsx`, `packages/contract/src/manifest.ts`
- Test: `packages/contract/src/manifest.test.ts`

**Interfaces (Produces):**
```ts
export type SceneDef = { id: string; label: string; start: number; end: number }; // seconds
export type PartInfo = { id: string; label: string; group: string; instanced?: boolean };
export type StudioManifest = {
  id: string; title: string; compositionId: string;
  fps: number; width: number; height: number; durationInFrames: number;
  scenes: SceneDef[]; parts: PartInfo[];
  subtitles?: string;                 // path relative to project dir
  scripts: { render: string; still: string; typecheck: string }; // npm script names
};
export type Quality = 'draft' | 'final';
export type PickEvent = { partId: string; instance?: number; point: [number, number, number]; frame: number };
export type StudioInputProps = { editor?: boolean; quality?: Quality; onPick?: (e: PickEvent) => void };
export function validateManifest(m: StudioManifest): string[]; // [] if ok
// <StudioProvider value={StudioInputProps & {frame:number}}> and
// <Part id="sprocket-left">…</Part>: a <group userData={{part:id}}>. When editor===true it attaches
// onClick that stopPropagation()s and calls onPick({partId:id, instance:e.instanceId, point, frame}).
```
`validateManifest` errors when:
- scenes are not sorted, are not contiguous, or don't cover `[0, durationInFrames/fps]`
- scene or part ids are duplicated
- an id is not kebab-case

- [ ] Write `manifest.test.ts`: a valid manifest gives `[]`; a gap 40→41, an overlap, a duplicate part id and `Sprocket_L` each give exactly one error.
- [ ] Run `npx vitest run packages/contract`. Expected: FAIL.
- [ ] Implement the types, `validateManifest`, `StudioProvider`/`useStudio`, `Part`.
- [ ] Run tests. Expected: PASS. Commit `feat(contract): shared Studio contract and Part wrapper`.
- [ ] Create worktrees: `git worktree add ../video-dev1 -b dev1/studio` and `git worktree add ../video-dev2 -b dev2/escalator`.

---

## dev2: escalator project

### Task E1: Move project, scene manifest, Part tagging
**Files:**
- Create: `projects/escalator/` (copy of `escalator-src/`, which stays untouched)
- Create: `projects/escalator/studio.json`
- Create: `projects/escalator/src/studio-entry.ts`
- Create: `projects/escalator/src/scenes.ts`
- Modify: `package.json` (deps + scripts `typecheck`, `still`, `render`, `test`)
- Modify: `Main.tsx`, `Others.tsx`, `Video.tsx`, `Root.tsx`
- Test: `projects/escalator/src/studio.test.ts`

**Interfaces:**
- Consumes: T0 types, `Part`, `StudioProvider`.
- Produces:
  - `studio-entry.ts` exports `{ manifest: StudioManifest; Video: React.FC<StudioInputProps> }`.
  - `studio.json` is the manifest, including scenes: intro 0–40, step 40–68, chain 68–92.5, tracks 92.5–125, drive 125–152, tension 152–178, safety 178–232, follow 232–250, others 250–300.
  - `src/scenes.ts` re-exports the scenes for the composition.

Steps:
- [ ] Write `studio.test.ts`:
  - `validateManifest(studio.json)` returns `[]`.
  - Every part id in `studio.json` appears exactly once as `<Part id="<id>"` across `src/**/*.tsx`.
  - Every `<Part id=` in source is listed in `studio.json`.
  - `parts.length` is between 40 and 80.
  - `steps`, `chain-links` and the pallets are `instanced: true`.
- [ ] Run `npm test -w projects/escalator`. Expected: FAIL.
- [ ] Wrap all parts in `<Part>`:
  - Split the merged geometries (tracks, truss, handrail, shell, spiral) per part.
  - Render steps and chain links as `InstancedMesh`, so `e.instanceId` is the step or link index.
  - `Video` reads `editor`/`quality` via `StudioProvider`.
  - Fix `@types/react` to 18 and add `package-lock` via root install.
- [ ] Run the tests. Expected: PASS.
- [ ] Run `npm run typecheck -w projects/escalator`. Expected: no errors.
- [ ] Run `npm run still -w projects/escalator -- --frame=4590 --out=out/e1-4590.png`. Expected: a PNG that looks like the original frame (compare to the same frame from `escalator-src`).
- [ ] Commit `feat(escalator): move project, scene manifest, Part tagging`.
- [ ] Report to the manager. This unblocks dev1's S1.

### Task E2: GPU render pipeline
**Files:**
- Create: `projects/escalator/scripts/render.mjs`
- Create: `projects/escalator/scripts/still.mjs`
- Create: `projects/escalator/scripts/gpu-check.mjs`
- Delete from project: `render.sh`

**Interfaces (Produces):**
- `npm run render -- [--frames=a-b] [--quality=final|draft] [--out=renders/x.mp4] [--chunks=N]`
  - stdout prints `PROGRESS <done>/<total>`, then `DONE <path>` or `FAILED <reason>` (exit ≠ 0).
  - Resumable: existing finished chunks are reused.
- `npm run still -- --frame=N [--quality=…] --out=path.png` prints `DONE <path>`.
- `gpu-check.mjs` exits 0 only if Chrome in the chosen `--gl` mode reports a hardware NVIDIA renderer (use `npx remotion gpu` or `chromium.getGpuInfo`).

Steps:
- [ ] Find a `--gl` mode (`angle-egl`, `egl`, `vulkan`, `angle`) where `gpu-check` passes, and record it in the script. Expected: an output line containing `NVIDIA` and `Hardware accelerated`.
- [ ] Implement the render:
  - Bundle once, with errors visible.
  - Render chunks in parallel, at a concurrency tuned for 12 GB VRAM.
  - Encode with `h264_nvenc` (via image sequence → ffmpeg, or lossless chunks → ffmpeg concat + nvenc; builder's choice).
  - Mux to a single MP4.
- [ ] Verify: `npm run render -- --frames=0-299 --out=renders/test10s.mp4`. Expected:
  - `ffprobe` shows 1920×1080, 30 fps, 300 frames, h264
  - `nvidia-smi` showed GPU utilisation during the run
  - the time per frame is printed
- [ ] Verify failure handling: run with an invalid `--gl` override or kill one chunk. Expected: `FAILED …`, non-zero exit, no `DONE`.
- [ ] Commit `feat(escalator): GPU render pipeline with NVENC`. Report the seconds-per-frame baseline.

### Task E3: Environment, IBL, shadows, tone mapping
**Files:**
- Create: `projects/escalator/src/look/Environment.tsx` (station: floor, ceiling, tiled walls, light fixtures, as Parts `station-*`)
- Create: `projects/escalator/src/look/Lighting.tsx`
- Create: `projects/escalator/public/hdri/*.hdr` (Poly Haven CC0, ≤ 4k)
- Modify: `Video.tsx`

**Interfaces:**
- `<Lighting quality>` and `<Environment>`.
- Shadows: soft (PCSS or VSM) with shadow-map size 1024 for draft and 4096 for final.
- Tone mapping ACES or AgX, the same in both qualities.

Steps:
- [ ] Implement:
  - HDRI loaded via `delayRender` and used as `scene.environment`; the background is the station geometry, not the HDRI.
  - `castShadow`/`receiveShadow` on the relevant meshes.
  - Ambient/hemisphere lights reduced to suit the IBL.
- [ ] Verify stills at frames 600, 1500, 4590, 7000, 8700 (draft and final). Expected: no black frames, no shadow acne, metal reflects the environment. Save them to `out/e3/`.
- [ ] Re-run the E1 tests and typecheck. Commit.

### Task E4: PBR materials and geometry detail
**Files:**
- Create: `projects/escalator/src/look/materials.ts`. A shared material library: `steelBrushed`, `aluminiumCast`, `chainSteel`, `rubberMatte`, `paintedTruss`, `glass` (MeshPhysical), `yellowEdge`, `motorPaint`. Create materials once and reuse them; no material per mesh.
- Modify: `Main.tsx` (the `M` wrapper delegates to the library; glass and cladding stop bypassing it), `Others.tsx`, step/chain/sprocket/motor geometry.

Steps:
- [ ] Implement:
  - Step treads and risers get real modelled cleats (grooves), which comb-plate teeth must visually mesh with.
  - Chains get link plates and rollers (instanced).
  - Sprockets get real teeth.
  - The motor gets cooling fins; the gearbox and brake get housings with bolts.
  - Roughness/normal detail is procedural or CC0 textures loaded under `delayRender`.
  - Highlights become subtle (builder's choice: rim/fresnel or soft emissive), still keyed by `hl()`.
- [ ] Verify the same 5 stills (final) into `out/e4/`. Run `npm run typecheck` and `npm test`. Expected: PASS.
- [ ] Commit, and report the stills to the manager for review.

### Task E5: Post-processing and final look sign-off
**Files:**
- Create: `projects/escalator/src/look/Post.tsx` (@react-three/postprocessing: N8AO/SSAO, DepthOfField with focus driven from `timeline.ts` camera target, Bloom, ToneMapping, mild LUT/colour grade). Only when `quality==='final'`.

Steps:
- [ ] Implement it, with deterministic parameters (focus distance computed from the frame).
- [ ] Verify:
  - the 5 stills into `out/e5/`
  - a 10 s test render via E2, measuring seconds per frame and projecting the full-render time
- [ ] Commit. The manager shows the stills and the projected time to the user. **Wait for user approval of the look.**

### Task E6: Full render
- [ ] Run `npm run render -- --out=renders/escalator_5min_1080p_realistic.mp4`.
- [ ] Verify with `ffprobe`: 5:00.000, 9000 frames, 1920×1080, 30 fps. Spot-check frames at the SRT cue boundaries.
- [ ] Report the total time. (Renders are not committed; only the scripts/source are.)

---

## dev1: Studio

### Task S2: Server core (pure Node, no UI). Starts right after T0.
**Files:**
- Create: `studio/package.json` (scripts `dev`, `test`, `typecheck`)
- Create: `studio/server/prompt.ts`, `studio/server/permissions.ts`, `studio/server/git.ts`, `studio/server/parts.ts`
- Create: `studio/shared/tags.ts`
- Test: `studio/server/*.test.ts`

**Interfaces (Produces):**
```ts
// shared/tags.ts
export type Tag =
  | { kind: 'part'; partId: string; label: string; instance?: number; frame: number; time: number; sceneId: string }
  | { kind: 'scene'; sceneId: string; label: string; start: number; end: number }
  | { kind: 'range'; start: number; end: number };
// server/parts.ts
export function resolvePartSource(projectDir: string, partId: string): Promise<{ file: string; line: number } | null>;
export function diffParts(before: PartInfo[], after: PartInfo[]): { removed: string[]; added: string[] };
// server/prompt.ts
export function buildPrompt(text: string, tags: Tag[], manifest: StudioManifest, sources: Record<string, { file: string; line: number } | null>): string;
// server/permissions.ts
export type Decision = 'allow' | 'deny' | 'ask';
export function decideTool(tool: string, input: Record<string, unknown>, projectDir: string): Decision;
// server/git.ts
export class GitUndo {
  constructor(repoDir: string, scopeDir: string);
  checkpointUserEdits(): Promise<string | null>;           // commit 'checkpoint: user edits' if scope dirty
  commitAgentTurn(request: string): Promise<string | null>; // commit msg 'studio: <request first line>' + trailer 'Studio-Turn: <id>'
  revertTo(commit: string): Promise<{ ok: true; reverted: string[] } | { ok: false; conflict: string[] }>;
}
```

Steps:
- [ ] Write failing tests.
  - `buildPrompt`: the output contains the user text verbatim, then a `Context:` block where each part tag renders as `- Part "Left sprocket" (sprocket-left), instance 12, at 02:33 (frame 4590), scene drive 125–152s, source src/Main.tsx:412`. It ends with the rules: deterministic frames, don't move scene timings, keep part ids stable, edit only inside the project.
  - `decideTool`:
    - `Edit`/`Write` inside projectDir → allow
    - `Edit` on `../studio/x` or an absolute path outside → deny
    - `Edit` on `scripts/render.mjs` or `package.json` → ask
    - `Bash` `npm run typecheck` or `npm run still -- --frame=1` → allow
    - `Bash` `npm install x`, `rm -rf`, `git push`, or anything else → ask
    - `Read`/`Glob`/`Grep` → allow
  - `GitUndo` (temp repo):
    - user dirty file → `checkpointUserEdits` makes a commit; clean → null
    - `revertTo(A)` with later agent commit B reverts B then A
    - **Review Focus #3**: a user hand-edit after A on the same lines → `{ok:false, conflict:[file]}`, and afterwards `git status` shows no revert in progress and the working tree equals the pre-call state
  - `diffParts`: a removed and an added id are detected.
- [ ] Run `npm test -w studio`. Expected: FAIL.
- [ ] Implement. `GitUndo` uses `git revert --no-edit` per commit, newest first, and `git revert --abort` on conflict (`simple-git` or `execFile`).
- [ ] Run the tests. Expected: PASS. Commit.

### Task S1: Studio shell + Player (after E1 is merged to main and into `dev1/studio`)
**Files:**
- Create: `studio/vite.config.ts` (alias `@project` → `$STUDIO_PROJECT/src/studio-entry.ts`, default `../projects/escalator`)
- Create: `studio/index.html`, `studio/src/main.tsx`, `studio/src/App.tsx`
- Create: `studio/src/preview/Preview.tsx`
- Create: `studio/server/index.ts` (Express + ws on port 5179, Vite in middleware mode, `GET /api/manifest`)

**Interfaces (Produces):**
- `usePlayer()` → `{ frame, time, seek(frame), play(), pause(), playing, rate, setRate }`
- `<Preview quality="draft" editor onPick={...}/>`
- `useManifest(): StudioManifest`

Steps:
- [ ] Build the layout like the HyperFrames screenshot (dark): chat on the left, preview in the centre with controls (play/pause, time `mm:ss / 05:00`, rate 0.5/1/2, loop, fullscreen), layers on the right, timeline at the bottom (placeholders for S3/S4).
- [ ] The Player uses `inputProps={{editor:true, quality:'draft', onPick}}`.
- [ ] **Review Focus #2**: the current frame is persisted in `sessionStorage` and restored after an HMR remount or full reload. A compile error shows the Vite overlay, and after a fix the frame is restored.
- [ ] Verify:
  - `npm run dev -w studio` opens http://localhost:5179, and the escalator plays.
  - Seeking to 02:33 and editing a colour in `Main.tsx` by hand → the preview updates and stays at 02:33.
  - Draft scrubbing is ≥ 24 fps (log the Player fps for a 5 s playback).
- [ ] Commit.

### Task S3: Claude bridge + chat panel
**Files:**
- Create: `studio/server/agent.ts`
- Create: `studio/server/session.ts`
- Create: `studio/src/chat/*`

**Interfaces:**
- `runAgent({prompt, cwd, canUseTool}, onEvent): Promise<{ok:boolean}>` uses `@anthropic-ai/claude-agent-sdk` `query()`, with `canUseTool` backed by `decideTool`. `'ask'` is relayed to the UI as an approval card (Approve/Deny).
- WS messages:
  - client → server: `{type:'ask', text, tags}`, `{type:'approve', id, allow}`, `{type:'undo', commit}`
  - server → client: `{type:'text'|'tool'|'approval'|'done'|'error'|'notice'|'busy', ...}`
- `session.ts` runs one turn at a time:
  1. `checkpointUserEdits`
  2. `resolvePartSource` for the tags
  3. `buildPrompt`
  4. `runAgent`
  5. `commitAgentTurn`
  6. re-read `studio.json`; `diffParts` → `notice` if any id was removed
  7. send `done` with the commit sha

Steps:
- [ ] Write a test for `session.ts` with a fake `runAgent` that writes a file. It asserts:
  - the checkpoint happens before and the commit after
  - `done` carries the sha
  - a second `ask` during a running turn yields `busy` (**Review Focus #4**)
  - a removed part id yields a `notice`
- [ ] Implement the bridge and the chat UI:
  - The input shows tag chips (removable ×).
  - Messages stream in.
  - Each finished turn shows "Worked for Ns, K files" and **"Go back to before this"** (calls `revertTo`; a conflict is shown as an error message, not silently).
- [ ] Verify manually: ask "make the yellow step edge orange", see the change in the preview at the same frame, undo it, and see it go back.
- [ ] Commit.

### Task S4: Timeline, layers tree, tags
**Files:**
- Create: `studio/src/timeline/Timeline.tsx`, `studio/src/timeline/srt.ts`
- Create: `studio/src/layers/Layers.tsx`
- Create: `studio/src/tags/store.ts`
- Test: `studio/src/timeline/srt.test.ts`, `studio/src/tags/store.test.ts`

**Interfaces:**
- `parseSrt(text): {index:number; start:number; end:number; text:string}[]`
- tag store: `addTag(t: Tag)` (dedupes identical tags), `removeTag(i)`, `clearTags()`, `tags`
- `sceneAt(time, scenes): SceneDef`

Steps:
- [ ] Write tests:
  - `parseSrt` on `projects/escalator/escalator_uk.srt` → 54 cues; cue 1 is 0–5 s; cue 54 is 296.2–300 s.
  - `addTag` dedupes.
  - `sceneAt(153, scenes).id === 'tension'`.
  - `sceneAt(300)` returns the last scene.
- [ ] Implement:
  - **Timeline:** time ruler, zoom, playhead drag-to-scrub, a scene clip row (click → scene tag), a subtitle row from the SRT (read-only, hover shows the text), and a range tag created by drag on the ruler (or `D` + drag).
  - **Preview pick:** `onPick` → part tag (with the instance and the current scene). Pointer move with no hit and clicks on the background do nothing (**Review Focus #1**). Hovering a part outlines it (editor mode only).
  - **Layers tree:** grouped by `PartInfo.group`. Clicking a layer → part tag. The picked part is highlighted in the tree.
- [ ] Verify manually: the Done-when scenario from spec §8 up to sending.
- [ ] Commit.

### Task S5: Render + Final still
**Files:**
- Create: `studio/server/render.ts`
- Create: `studio/src/render/*`

**Interfaces:**
- `POST /api/still {frame}` → runs the project's `still` script (`--quality=final`) → `{url}`. The UI overlays the PNG on the preview until it's dismissed.
- `POST /api/render` → runs the `render` script and streams `PROGRESS`/`DONE`/`FAILED` over WS. The UI shows a progress bar and the output path.
- Mutual exclusion with agent turns (**Review Focus #4**).

Steps:
- [ ] Test `render.ts` with a fake script that prints `PROGRESS 1/2`, `PROGRESS 2/2`, `DONE x.mp4` → events in order. A fake that prints `FAILED boom` exiting with code 1 → an error event carrying the stderr tail. Starting a render during a turn → `busy`.
- [ ] Implement. Verify the real still at 02:33 and a 10 s render via the UI.
- [ ] Commit.

### Task S6: Acceptance
- [ ] Run spec §8 end to end in the browser on merged `main`:
  - click the sprocket at 02:33, click the drive clip
  - type "make the sprocket teeth sharper"
  - the change appears at the same frame
  - undo
- [ ] Record a GIF.
- [ ] The manager reports to the user.

---

## Order and merges
1. T0 (manager)
2. In parallel: S2 (dev1) and E1 (dev2)
3. The manager merges E1 → main → dev1 merges main
4. In parallel:
   - dev1: S1 → S3 → S4 → S5
   - dev2: E2 → E3 → E4 → E5
5. The manager merges each finished task to main after review, and the user approves the look (E5)
6. E6 + S6
