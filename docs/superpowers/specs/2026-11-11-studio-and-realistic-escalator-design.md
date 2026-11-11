# Studio + Realistic Escalator: Design

Date: 2026-11-11
Status: draft, waiting for approval

## 1. Intent

The user makes 3D explainer videos entirely in code (Remotion + Three.js). The first one is a 5-minute escalator explainer (`escalator-src/`, rebuilt from Jared Owen's Blender film). Two problems:

1. **Changing the video means editing code blind.** The user wants to work like HyperFrames (heygen-com/hyperframes): a video-editor UI in the browser where you **click any part of the preview or the timeline and ask Claude to change it**. HyperFrames does this for HTML videos. We want it for Three.js/Remotion.
2. **The escalator looks too simple.** It has flat materials, no shadows and no environment. It also rendered on CPU (SwiftShader) in about 1h45m. The user wants it more realistic and rendered on the GPU.

Order: build the platform ("Studio") first, then use it on the realism pass. Two Sonnet developer agents (dev1, dev2) do the work and the manager (main session) coordinates.

## 2. Goals

### Studio (the platform)
- Runs locally and is opened in the browser, with a layout like the HyperFrames screenshot:
  - left: chat with Claude
  - centre: preview with play/pause, scrub, speed and loop
  - right: parts/layers tree
  - bottom: timeline showing the scenes, a subtitle (SRT) track and a playhead
- **Click-to-ask (option B, chosen by the user):**
  - Clicking a 3D part in the preview, a scene clip on the timeline, or dragging a time range on the timeline adds a **tag** to the chat input.
  - Tags accumulate, so several can be attached to one request.
  - A part tag carries: part id, label, source file and line, current frame/time and current scene.
  - A scene tag carries the scene id and its time range.
  - A range tag carries start and end times.
- **The user types a request and sends it.** A local Claude Code agent edits the project source, with the tags turned into precise context. Its reply and progress stream into the chat.
- After an edit, **the preview hot-reloads and stays on the same frame**.
- **Undo per request:** every Claude change is a git commit, and each chat message has "Go back to before this", like HyperFrames.
- **Render button:** runs the GPU render pipeline (below) with a progress display and produces the MP4.

### Realistic escalator
The user approved this look:
- **Materials**
  - PBR materials: brushed stainless cladding/skirts; die-cast aluminium steps with real modelled grooves (cleats) on tread and riser; oily dark steel chains with modelled links; matte black rubber handrail; painted steel truss.
  - Glass balustrade uses `MeshPhysicalMaterial` (transmission or a convincing fake).
- **Lighting**
  - The escalator sits in a metro-station environment: floor, ceiling and walls around it.
  - Image-based lighting comes from a CC0 HDRI (Poly Haven), bundled locally.
  - Soft shadows and ambient occlusion.
- **Camera / post:** depth of field on close-ups, subtle bloom, filmic tone mapping (ACES or AgX), mild colour grade.
- **More geometry detail where the camera gets close:** sprocket teeth, bolts, motor cooling fins, gearbox housing, chain rollers/link plates.
- **Unchanged:** the same 5:00 length, the same scene order and the same camera story, so `escalator_uk.srt` (54 cues) still lines up. Part highlights stay but become subtler (builder picks how: rim/outline glow, or a softened emissive).
- **Output:** 1920×1080, 30 fps, H.264 MP4, no text in frame.

### GPU rendering
- The WebGL render must run on the RTX 3060, not SwiftShader/swangle. Verify through the GPU info Chrome reports during the render.
- Encode with NVENC (`h264_nvenc`/`hevc_nvenc`) where it pays off. One option is to have Remotion output an image sequence or lossless intermediate, then encode with ffmpeg NVENC.
- Target: full 5-minute render well under the old 1h45m. Aim for ≤ 45 min (stretch goal, not a hard requirement).
- **User's decision: the look wins.** If realism (DOF, AO, glass) and render time conflict, keep the approved look. Render time only has to beat 1h45m.

## 3. Non-goals
- Multi-user, accounts, cloud hosting, sharing links.
- Supporting arbitrary HTML videos the way HyperFrames does. Studio targets Remotion + Three.js projects only.
- Voice-over, English SRT, vertical/Shorts cut (possible later).
- Full path tracing / ray-traced render.
- Burned-in text or subtitles.

## 4. Anti-goals (would count as failure even if it "works")
- The editor holding its own copy of the video state that drifts from the code. **Code stays the single source of truth**, and Studio only reads it and asks Claude to edit it.
- A final render that looks different from the Studio preview (other than the quality settings described below).
- Breaking subtitle sync: scene timings must not move unless the user asks.
- Non-deterministic frames: every frame must still be a pure function of the frame number (no `Date.now`, no unseeded randomness, no physics stepping).

## 5. Constraints and environment
- Linux, 8 CPU cores, 31 GB RAM, NVIDIA RTX 3060 12 GB (driver 580, CUDA 13), Node 22, npm 10, ffmpeg 6.1 with NVENC.
- Existing source: `escalator-src/` (Remotion 4.0.x, @remotion/three, three 0.187, R3F 8, React 18). Findings from reading it:
  - One composition `Escalator`, 9000 frames, 30 fps, 1920×1080.
  - `timeline.ts` uses seconds. It holds highlight windows `H`, 36 camera keys `KEYS` and a step-follow shot from 232 to 256 s.
  - All materials go through one wrapper `M` in `Main.tsx` (meshStandardMaterial, emissive used for highlights). Glass and some cladding bypass it.
  - No mesh has a name, `userData` or click handler. Tracks, truss, handrail, shell and spiral are *merged* geometries.
  - No shadows, no env map, no postprocessing, no drei.
  - `render.sh` has a hardcoded wrong path, uses `--gl=swangle`, silences bundle errors and has no concat step.
  - `@types/react` 19 vs React 18 mismatch.
- Claude integration must use the user's local Claude Code login, with no separate API key. Use the Claude Agent SDK (TypeScript) or `claude -p --output-format stream-json`. Builder's choice.
- Stay on R3F v8 / React 18 unless Remotion requires otherwise. Use versions compatible with that: drei v9, @react-three/postprocessing v2.
- Async assets (HDRI, textures, models) must use Remotion `delayRender`/`continueRender`, so no frame renders before they load.

## 6. Decided how (manager's calls; the user approved the overall direction)

### Repo layout
- `/home/vkopytsia/Projects/video` becomes a git repo using npm workspaces:
  - `studio/`: the editor app (front end + local server)
  - `projects/escalator/`: the escalator Remotion project, moved from `escalator-src/` (that folder is kept untouched as the original reference until the new one works)
  - `docs/`

### Studio architecture
- **Front end:** Vite + React + TypeScript. The preview uses `@remotion/player`, importing the project's composition directly so Vite HMR hot-reloads it. Seek, play and the current frame come from the Player API.
- **Local server:** Node, using HTTP plus WebSocket. It handles:
  - Spawning and streaming the Claude agent: working directory = project folder; the prompt = user text plus serialised tags plus a short system note about project conventions.
  - Git commit after each agent turn, and revert on "Go back to before this".
  - Starting renders and streaming progress.
  - Serving the project manifest.
- **One project open at a time**, chosen by path or config. Only the escalator is needed now, but nothing escalator-specific goes inside `studio/`.

### The contract between Studio and a project
This is the interface dev1 and dev2 build against in parallel. Each project exports:
1. **Scene manifest**: `scenes: {id, label, start, end}[]` in seconds, the single source used by both the composition and the timeline. For the escalator, name the existing ranges: intro/truss 0–40, step 40–68, chain 68–92.5, tracks 92.5–125, drive 125–152, tension 152–178, handrail/comb/stop/brushes 178–232, follow 232–250, other types 250–300 (label boundaries only; see 6b).
2. **Part tagging**: a `<Part id="sprocket-left" label="Left sprocket" src={import.meta-derived file:line or explicit string}>` wrapper (or a `part` prop on `M`) that sets `userData.part` on every mesh under it and registers the part in a parts registry. That registry feeds the layers tree. Merged geometries must be split, or merged per part, so a click resolves to one meaningful part.
3. **Editor mode flag** passed via `inputProps`:
   - When on, the composition enables R3F pointer events and calls `onPick({partId, point, frame})`.
   - When off (final render), there are no handlers and no editor-only visuals.
   - First verify that pointer events work inside `@remotion/three`'s `ThreeCanvas` in the Player. If they don't, fall back to Studio raycasting: the composition exposes the scene/camera through a ref callback.
4. **Quality flag** in `inputProps`: `draft` (no DOF/AO, lower shadow resolution, for smooth scrubbing in Studio) vs `final` (everything on). Draft and final must otherwise look the same: same lights, materials and camera.
5. **Subtitles**: Studio reads `projects/escalator/escalator_uk.srt` as a read-only reference track on the timeline.

### Claude request format
- The server builds the prompt as: user text, then a "Context" block with each tag (part id, label, file:line, frame and time, scene id and range), then a note:
  - keep frames deterministic
  - don't shift scene timings unless asked
  - Part ids are stable
- The agent can edit any file in the project folder and nothing outside it.

### Work split
- **dev1 (Sonnet), Studio:** repo/workspace setup; editor UI (the four panels); Player integration; tags; local server; Claude bridge; git undo; Render button wired to the project's render script.
- **dev2 (Sonnet), escalator project:**
  - move the source into `projects/escalator`
  - implement the contract (scene manifest, `<Part>` tagging with split merged meshes, editor/quality flags)
  - realism pass
  - GPU render pipeline (`render.sh` replacement: correct GL backend, chunking with concat, NVENC encode, honest error output)
- Order: dev2 does the contract first (small), so dev1 can test click-to-ask against real parts early. The realism pass and Studio UI then proceed in parallel.
- The manager reviews each milestone (screenshots and sample frames), integrates, and reports to the user.

## 6b. Settled after builder review (manager's calls)
- **Git and undo:**
  - Before each agent turn, the server commits any uncommitted user changes as `checkpoint: user edits`.
  - After the turn, it commits the agent's changes as one commit whose message is the request text.
  - "Go back to before this" does a `git revert` of that agent commit (and of later agent commits, newest first). It never uses `reset --hard`, so user work is never destroyed.
  - All work happens on the current branch.
- **Preview vs final:**
  - Draft keeps the same materials, HDRI lighting, tone mapping, colour grade and shadows (at lower shadow-map resolution). It drops only DOF, AO and bloom.
  - Studio adds a **"Final still"** button that renders the current frame at final quality via Remotion `renderStill` (through the GPU path) and shows it over the preview.
  - Target scrubbing in draft: about 24 fps or better on the 3060.
- **Part granularity:**
  - Parts are at component level, roughly 40–80 parts in total (e.g. truss, cladding-left, track-front-wheels, sprocket-left, motor, brake, gearbox, tension-spring-left, comb-plate-top…).
  - Repeated items (steps, chain links, pallets) are **one part per kind**, rendered instanced. A click also reports the instance index, so a tag can read "Step #12".
  - Every part is clickable. The layers tree groups parts by assembly.
- **Stable ids:**
  - Part ids are a project rule: never renamed or removed unless the user asks.
  - After each agent turn, the server re-reads the parts registry and posts a chat notice if any id disappeared or was renamed.
- **Agent permissions:**
  - The agent may read and edit files only inside the project folder.
  - Bash is limited to type-checking and rendering stills or sample frames for self-verification.
  - Installing packages or editing the render script requires the user's approval in the chat (the server relays the permission request).
  - Use the Agent SDK's permission callback or equivalent to enforce this.
- **Hot reload:** a Player remount that restores the same frame is acceptable. A brief flash is fine. Losing the playhead position is not.
- **Scenes are labels:**
  - The camera keys and highlight windows stay keyed to absolute seconds and do not move.
  - The scene manifest only names time ranges for the timeline and tags. Overlaps are resolved by moving label boundaries only: tracks 92.5–125, drive 125–152, follow 232–250, other types 250–300.
  - The video and subtitle timing do not change.

## 7. Left to the builders
- Studio visual design details (dark theme like HyperFrames is the reference), component library, state management.
- Exact highlight technique, exact HDRI choice, exact post-effect parameters, how much geometry detail per part.
- Whether NVENC encode happens via an image sequence or another route, and chunk count/concurrency, as long as the GPU is used and output is correct.
- Agent SDK vs CLI for the Claude bridge.
- Testing approach (at minimum: Studio server unit tests for prompt building and git undo; the escalator renders sample frames without errors; a full render's duration equals 5:00).

## 8. Done when
- The user can open Studio, click a sprocket at 02:33, click the "drive" scene clip, type "make the sprocket teeth sharper", and see Claude's change appear in the preview at the same frame, then undo it.
- The escalator re-renders in full on the GPU in under 1h45m (ideally ≤ 45 min), 5:00 long, synced with `escalator_uk.srt`, with the approved realistic look. The user reviews sample frames before the full render.
