# Studio: top menu, multi-project, assets panel, chat attachments

Date: 2026-11-11. Status: draft for approval. Asset storage decided by the user: Git LFS.

## Intent

Studio today edits exactly one video (`projects/escalator`, chosen at startup by `STUDIO_PROJECT`). The user wants
Studio to feel like a real editor:

1. A **top menu bar** (File, Edit, Render, Help) instead of the title-only header.
2. **Several projects**: create a new, empty video project and switch between existing ones without restarting Studio.
3. An **Assets manager** for audio and images that belong to the video.
4. **Attachments in the Claude chat**: screenshots, photos, text files that Claude reads to answer or to make changes.

Mockups shown to and accepted by the user: menu + chat attachments, Assets tab, New project dialog
(scratch screenshots; the layout below is the source of truth).

## Goals

- File menu: **New project…**, **Open project ▸** (submenu listing folders in `projects/`), **Add asset…**,
  **Close project**.
- Edit menu: **Undo last Claude change**: reverts the newest `Studio-Turn:` commit in the current project that has
  not already been reverted, so repeated clicks walk further back. No redo. If the revert conflicts (e.g. an asset
  commit later touched the same files) it is aborted and a message explains why. *My call.*
- Render menu: **Render video**, **Render range…**, **Final still (current frame)**, **Cancel render**. These call
  the existing render/still flow; the existing toolbar controls under the preview stay.
- Help menu: **About Studio**: a dialog with Studio version (`studio/package.json`), open project name and path,
  Remotion version, one-line description.
- Left column becomes **tabs: Chat | Assets** (room for more tabs later).
- Chat input accepts files via a 📎 Attach button, drag-and-drop onto the chat, and clipboard paste (screenshots).
  Attached files show as removable cards above the input and as thumbnails/cards in the sent user message.
- Assets tab lists the open project's `public/` files grouped as Audio, Images, Other, with size (and duration for
  audio, dimensions for images), ▶ preview for audio, thumbnail for images, an **+ Add asset** button and a drop zone.
  Per-file menu: **Rename**, **Delete** (confirm), **Ask Claude to use it**.
- New project: dialog asks for a name, creates `projects/<name>` with an **empty scene (a camera and a light)**, then
  Studio switches to it.

## Non-goals

- Opening folders outside `projects/` (user decided: inside `projects/` only).
- Adding assets automatically to the video. An added asset only sits in `public/`; Claude wires it in when asked
  ("use ambient_station.mp3 as background music").
- Chat attachments becoming project files. They go to Claude only, for that one message.
- An audio timeline/mixer, image editing, or asset transcoding.
- Conversation memory across turns (still none today; unchanged).

## Anti-goals (would count as failure even if it "works")

- Weakening the security model: project code must still run only in the sandboxed preview iframe; no project modules
  loaded into the Studio page or evaluated in the Studio Node process; every new HTTP route behind the existing auth.
- Widening agent permissions. The agent's allowed area simply follows whichever project is open.
- Breaking the escalator: its timing, `timeline.ts`, scripts and render output must be untouched.
- Switching projects mid-turn or mid-render and leaving things half on one project, half on another.

## Constraints (from the repo)

- `projectDir` is captured at startup by: `RenderManager`, manifest/SRT readers, `Session` (incl. `GitUndo`,
  `decideTool`, `approvalDetail`, `runAgent` cwd), and the in-process preview Vite (`publicDir`, `@project` alias,
  `server.fs.allow` fixed at `createVite` time). `vite.preview.config.ts` also reads `STUDIO_PROJECT` itself.
- Only one agent turn or render at a time; Studio respects `renders/.render.lock`.
- Render stdout protocol (`PROGRESS`/`DONE`/`FAILED`) stays as is.
- `express.json()` default 100 KB limit; no upload handling exists yet.
- Agent prompt is a plain string today (`agent.ts`); the Agent SDK `query` also accepts streamed user messages with
  content blocks (text, image, document).
- Run `npm test` and `npm run typecheck` before each commit; small logical commits; add tests for every rule change.

## Design

### 1. Project switching (server)

- Introduce a single **project context** object holding `projectDir`, `RenderManager`, `Session`, and the preview
  Vite server. `index.ts` routes and the WebSocket handler read the current context instead of closed-over values.
- `vite.preview.config.ts` becomes a function of `projectDir` (no own env read).
- `GET /api/projects` → folders directly under `<repo>/projects/` that contain a `studio.json`; each with `id`,
  `title` (from `studio.json`, read as a file), and whether it is open.
- `POST /api/project/open {name}` → validate name (must be one of the listed folders; no path separators); refuse
  with a clear message if an agent turn or render is running or `renders/.render.lock` belongs to a live process;
  otherwise close the old preview Vite, build the new context, start the new Vite under the **same** preview port and
  secret path, and broadcast `{type:'project-changed'}` over the WebSocket.
- `POST /api/project/close` → same busy check; Studio enters a "no project" state (welcome screen with New / Open).
  Agent, render and asset routes return 409 "no project open" in that state.
- *My call (GPU is shared):* "a render is running" means a live-pid `renders/.render.lock` in **any** project under
  `projects/`. That blocks starting another render, switching, creating and closing projects.
- Startup still honours `STUDIO_PROJECT` (default `projects/escalator`). *My call:* the last opened project is not
  remembered across Studio restarts.

### 2. New project (server)

- `POST /api/project/new {name}`. Name rule: `^[a-z][a-z0-9-]{1,39}$`, folder must not exist.
- Copies a template from `studio/templates/empty/` into `projects/<name>`, substituting name/title/composition id.
  The template is plain files copied by Studio; nothing from it is imported or executed in the Studio process.
- Template contents: `package.json` (name `@projects/<name>`, same `render`/`still`/`typecheck`/`test` scripts and
  dependency set as escalator), `studio.json`, `src/index.ts` (`registerRoot`), `src/Root.tsx` (composition from the
  manifest values), `src/studio-entry.ts`, `src/Video.tsx` (R3F canvas, a perspective camera, one key light + ambient,
  dark background), `scripts/render.mjs` and `scripts/still.mjs` (generic versions that read `compositionId` from
  `studio.json` instead of the escalator's hardcoded `"Escalator"`), `public/` (empty, with `.gitkeep`),
  `tsconfig.json`.
- *My calls:* 1920×1080, 30 fps, **10 s (300 frames)**, one scene "Scene 1" spanning the whole video, and one
  pickable part (`light` or a small floor) only if `validateManifest` requires at least one part.
- After copying: if the workspace needs linking for `@studio/contract` or the scripts to resolve, Studio runs
  `npm install` for that workspace itself (user-initiated from the menu, so not an agent approval), showing progress
  in the dialog. The builder verifies whether this is needed.
- Then commit `studio: new project <name>` and open it (as §1). *My call:* new projects are normal workspaces
  (root `projects/*`), so this commit includes the new folder **and** the root `package-lock.json` if install changed
  it; the template must pass root `npm test` and `npm run typecheck` as created, so the repo stays green.
- *My call on scripts:* the template's `scripts/` are full copies of escalator's `render.mjs`, `still.mjs`,
  `gpu-check.mjs`, `render-lib.mjs` (chunks, resume, quality, lock, stdout protocol), changed only to read
  `compositionId`/entry from `studio.json`. Escalator's own scripts are not touched. Drift is accepted.

### 3. Assets (server)

- Assets are the files under `<project>/public/`. New uploads go to `public/audio/` or `public/images/` by type.
- `GET /api/assets` → list of `{path, kind: audio|image|other, size}` (walk `public/`, skip dotfiles).
- `GET /api/assets/file?path=` → serves the file to the Studio page for thumbnails/audio preview, with correct
  `Content-Type`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: sandbox` (so an SVG opened
  directly cannot script the Studio origin).
- `POST /api/assets?name=` → streamed raw upload (no JSON body), max **200 MB** per file. Accepted: audio
  `mp3 wav ogg m4a aac flac`, images `png jpg jpeg webp gif svg`. Name sanitised to `[a-z0-9._-]`, collision gets
  `-2`, `-3`…
- `POST /api/assets/rename {path, newName}`, `POST /api/assets/delete {path}`.
- All paths go through the existing inside-project check (no `..`, symlinks resolved, must stay under `public/`).
- Each add/rename/delete is one git commit (`studio: add asset audio/x.mp3`, etc.). These commits do **not** carry
  `Studio-Turn:`, so Edit → Undo only undoes Claude's changes.
- **Storage: Git LFS (user's decision).** Files under `projects/*/public/audio/` and `projects/*/public/images/`
  are tracked by LFS via the repo-root `.gitattributes` (the existing escalator HDR is outside these folders), so large files don't bloat history. Setup is a
  one-time, human-approved step (`git lfs install`, `.gitattributes`); the existing escalator HDR is **not** migrated
  (no history rewrite), only new files go to LFS. If `git lfs` is missing, Studio still saves the asset but shows a
  warning and does not commit it until LFS is available.
- Busy rule: asset changes are refused while an agent turn or render runs.

### 4. Chat attachments

- UI keeps attachments in memory until Send; nothing is written to disk.
- Send uploads them with the ask: `POST /api/attachments` (raw, per file) returns a short-lived id held in server
  memory for that Studio session; the WebSocket `ask` message gains `attachments: string[]` (ids). Ids are consumed
  by the turn and dropped afterwards.
- `agent.ts` switches from a string prompt to a single streamed user message whose content is: the built prompt text,
  then one block per attachment:
  - images `png jpeg gif webp` → image block (max 5 MB each; larger images are downscaled in the browser before
    upload),
  - `pdf` → document block (max 20 MB),
  - text-like files (valid UTF-8, e.g. `txt md json csv ts tsx js srt log`) → text block wrapped with the file
    name, max 300 KB,
  - anything else is refused in the UI with a message ("Claude can't read .zip files").
- Limits per message: 10 files, 30 MB total. *My call on all limits and types.*
- Sent user messages show image thumbnails and file-name cards. Attachments are not re-sent on later turns.

### 5. UI

- Header becomes a menu bar: File, Edit, Render, Help on the left; project title + path centered. Menus open on
  click, close on outside click/Escape, keyboard navigable. Shortcuts: Ctrl+N new project, Ctrl+O open,
  Ctrl+Z is **not** bound (avoid clashing with text editing).
- Disabled states: Render items and asset changes greyed while busy; Open/New/Close greyed during a turn or render
  with a tooltip saying why.
- Left column: tabs **Chat | Assets**; selected tab remembered in `localStorage`.
- "Ask Claude to use it" switches to Chat and adds an **asset chip** (like the existing part/scene tag chips);
  `prompt.ts` includes the asset path (e.g. `public/audio/ambient_station.mp3`, `staticFile("audio/…")`).
- On `project-changed`: reload manifest, subtitles, assets, layers; reload the preview iframe; clear the chat view
  (it belonged to the old project); reset timeline position to 0.
- No-project state: centre shows a welcome panel with New project and the project list.
- About dialog as in Goals.

## Tests (minimum)

- Project name validation; open refuses unknown names, path tricks, and busy state; new refuses existing folder.
- The empty template passes `validateManifest` and the template's manifest/Root agree on fps/size/duration.
- Asset paths: traversal, symlink escape, wrong extension, size limit, name sanitising, collisions.
- Attachment classification (image/pdf/text/refused) and limits; prompt content-block assembly.
- Permissions: `decideTool` uses the *current* project dir after a switch (old project now outside).
- Existing tests stay green; escalator untouched.

## Left to the builder

- Component structure, styling details, menu implementation (no new UI library needed).
- Exact SDK message shape for streamed prompts (verify against the installed `@anthropic-ai/claude-agent-sdk`).
- Whether `npm install` is needed after creating a project (§2).
- How to read audio duration / image size (browser-side metadata is fine).
