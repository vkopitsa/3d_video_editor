# Studio Menu, Projects, Assets and Chat Attachments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a File/Edit/Render/Help menu bar, runtime project switching and creation, an Assets tab, and file
attachments in the Claude chat to Studio.

**Architecture:** A new server-side `ProjectHost` owns everything that used to capture `projectDir` at startup
(Session, RenderManager, preview Vite) and rebuilds them on open/close. Assets and attachments are new focused server
modules behind the existing auth. The UI gains a menu bar, dialogs, a tabbed left column, and an attachment-aware chat
input; the preview iframe stays the only place project code runs.

**Tech Stack:** TypeScript, Express 4, ws, Vite 5 (middleware mode), React 18, vitest 2 (node env, no DOM),
`@anthropic-ai/claude-agent-sdk` ^0.3.322, git / git-lfs CLI.

**Spec:** `docs/superpowers/specs/2026-11-11-studio-menu-assets-attachments-design.md`

## Global Constraints

- Security: project code runs only in the sandboxed preview iframe; never import/evaluate project modules in the
  Studio page or Node process; every new `/api/*` route sits behind the existing auth middleware.
- Do not widen `server/permissions.ts`; the agent's area follows the open project only.
- Do not edit `projects/escalator/**` or `escalator-src/**`.
- Render stdout protocol `PROGRESS n/m` / `DONE <path>` / `FAILED <reason>` unchanged.
- Project name: `^[a-z][a-z0-9-]{1,39}$`; projects live only directly under `<repo>/projects/`.
- New project defaults: 1920×1080, 30 fps, 300 frames (10 s), one scene `{ id: "scene-1", label: "Scene 1", start: 0, end: 10 }`, `parts: []`.
- Asset types: audio `mp3 wav ogg m4a aac flac` → `public/audio/`; images `png jpg jpeg webp gif svg` → `public/images/`; max 200 MB per file; names sanitised to `[a-z0-9._-]`, collisions get `-2`, `-3`…
- Attachments: images `png jpeg gif webp` ≤ 5 MB each (browser downscales larger ones); `pdf` ≤ 20 MB; UTF-8 text ≤ 300 KB; max 10 files and 30 MB per message; anything else refused with "Claude can't read .<ext> files".
- Busy = agent turn running, or a Studio render running, or a live-pid `renders/.render.lock` in **any** `projects/*`. Busy blocks: open/new/close project, starting a render, asset changes.
- Git: asset/new-project commits have no `Studio-Turn:` trailer; asset commits only when `git lfs version` succeeds, otherwise save + warn.
- Run `npm test` and `npm run typecheck` before every commit; small commits; commit messages end with the session attribution lines.

## Review Focus

1. Switching projects while the preview iframe is open — expected: iframe reloads onto the new project with HMR working; the old Vite's HMR socket listener is gone (no duplicate `upgrade` handlers on `previewServer`).
2. Opening a project whose `studio.json` is broken — expected: open fails with the readable `readManifestFile` error and Studio stays on the previous project (no half switch).
3. Uploading an asset with a hostile name (`../../x.mp3`, `.git/x.png`, `a/b.wav`, unicode) — expected: stored as a sanitised flat name under `public/audio|images/`, never elsewhere.
4. Pasting a large screenshot (e.g. 12 MB PNG) — expected: downscaled in the browser below 5 MB and sent, not refused.
5. Edit → Undo when the newest Claude turn belongs to a *different* project — expected: only the open project's turns are considered.

Each line has its test in the owning task (Tasks 1, 1, 3, 7, 5).

---

## File Structure

Server (`studio/server/`):
- `projects.ts` (new): list/validate project names, any-project render lock, `createProject` from template.
- `projectHost.ts` (new): the current project context and its lifecycle.
- `assets.ts` (new): classify, sanitise, list, resolve, add/rename/delete asset files.
- `attachments.ts` (new): classify attachments, in-memory store, content blocks.
- `lfs.ts` (new): `hasGitLfs()`.
- `git.ts` (modify): `commitPaths`, `lastUndoableTurn`.
- `agent.ts`, `session.ts`, `prompt.ts`, `index.ts` (modify).
- `studio/vite.preview.config.ts` (modify → factory).
- `studio/templates/empty/**` (new template, not in any tsconfig/workspace).
- `studio/shared/tags.ts` (modify: asset tag).

UI (`studio/src/`):
- `menu/MenuBar.tsx`, `menu/menuModel.ts` (+ test), `menu/dialogs.tsx` (New project, Render range, About).
- `projects/useProject.ts` (current project, list, open/new/close calls), `projects/Welcome.tsx`.
- `left/LeftTabs.tsx`, `assets/AssetsPanel.tsx`, `assets/assetsApi.ts`.
- `chat/attachments.ts` (+ test), `chat/AttachmentCards.tsx`, changes to `chat/ChatPanel.tsx`, `chat/useChat.ts`.
- `App.tsx`, `manifest.tsx`, `styles.css`.

---

### Task 1: Project host and runtime switching (server)

**Files:**
- Create: `studio/server/projects.ts`, `studio/server/projectHost.ts`, `studio/server/projects.test.ts`, `studio/server/projectHost.test.ts`
- Modify: `studio/vite.preview.config.ts`, `studio/server/index.ts`, `studio/server/session.ts` (ServerMsg)

**Interfaces:**
- Produces (`projects.ts`):
  - `export const PROJECT_NAME = /^[a-z][a-z0-9-]{1,39}$/;`
  - `export type ProjectInfo = { name: string; title: string; open: boolean };`
  - `export async function listProjects(projectsDir: string, openName: string | null): Promise<ProjectInfo[]>` — subfolders with a readable `studio.json`; title from it (read as JSON), falls back to name; sorted by name.
  - `export async function anyLiveRenderLock(projectsDir: string): Promise<string | null>` — returns the project name holding a live lock (uses `liveRenderLock` from `render.ts`).
- Produces (`projectHost.ts`):
  - `export type ProjectContext = { name: string; dir: string; session: Session; render: RenderManager };`
  - `export type HostDeps = { repoDir: string; projectsDir: string; makeContext(dir: string): Promise<ProjectContext>; disposeContext(c: ProjectContext): Promise<void>; startPreview(dir: string): Promise<void>; stopPreview(): Promise<void>; broadcast(m: unknown): void };`
  - `export class ProjectHost { constructor(d: HostDeps); current(): ProjectContext | null; busyReason(): Promise<string | null>; open(name: string): Promise<{ ok: true } | { ok: false; error: string }>; close(): Promise<{ ok: true } | { ok: false; error: string }> }`
  - `open` order: validate name → busy check → `readManifestFile(newDir)` (fail → error, nothing changed) → dispose old → stop preview → make new context → start preview → broadcast `{ type: 'project-changed', name }`. `close` broadcasts `{ type: 'project-changed', name: null }`.
  - `ServerMsg` gains `| { type: 'project-changed'; name: string | null }`.
- Produces (`vite.preview.config.ts`): `export function previewConfig(projectDir: string, secret: string): UserConfig` (no env reads); keep a default export only if something else imports it (check with grep).
- HTTP: `GET /api/projects` → `ProjectInfo[]`; `POST /api/project/open {name}`; `POST /api/project/close`. With no project open, `/api/manifest`, `/api/subtitles`, `/api/render`, `/api/still`, `/api/assets*` return `409 { error: 'No project is open.' }`; WS `ask`/`undo` reply `{type:'error', message:'No project is open.'}`. `GET /api/config` adds `project: string | null`.

- [ ] **Step 1: Write failing tests** in `projects.test.ts` (tmp dirs via `fs.mkdtemp`):
  - `PROJECT_NAME` accepts `bridge-demo`, `a1`; rejects `A`, `1abc`, `a`, `a/b`, `..`, `a_b`, 41-char name.
  - `listProjects` returns only folders with `studio.json`, marks `open`, uses the manifest title.
  - `anyLiveRenderLock` returns the name for a lock with `pid: process.pid`, null for a dead pid (`pid: 2**30`) and for no lock.

  In `projectHost.test.ts` with fake deps (recording call order):
  - `open('missing')` → `{ok:false}`; `open('../x')` → `{ok:false}`; no deps called.
  - busy (fake session `busy: true`) → `{ok:false, error: /Claude/}`, old context kept.
  - broken `studio.json` in target → `{ok:false, error: /studio.json/}`, `current()` still the old one, `stopPreview` not called. *(Review Focus 2)*
  - success → calls in order `disposeContext, stopPreview, makeContext, startPreview, broadcast({type:'project-changed', name})`.
  - `close()` → `current()` is null, broadcast with `name: null`.
- [ ] **Step 2: Run** `npx vitest run studio/server/projects.test.ts studio/server/projectHost.test.ts` — expect FAIL (modules missing).
- [ ] **Step 3: Implement** `projects.ts`, `projectHost.ts`, `previewConfig`.
- [ ] **Step 4: Rewire `index.ts`**: compute `projectsDir = <repoDir>/projects`; routes and WS read `host.current()`. Preview: `previewApp.use((req, res, next) => previewVite ? previewVite.middlewares(req, res, next) : res.status(503).end())` where `startPreview` creates Vite from `previewConfig(dir, previewSecret)` with `hmr: { server: previewServer }` and `stopPreview` closes it. After `stopPreview`, assert `previewServer.listenerCount('upgrade')` returned to its pre-start value; if Vite leaves its listener, remove it explicitly (record listeners before/after `createVite`). *(Review Focus 1)* Session's `externalBusy` and RenderManager's `externalBusy` also consult `anyLiveRenderLock`. Startup opens `STUDIO_PROJECT` (default `projects/escalator`) via `host.open(basename)`.
- [ ] **Step 5: Run** `npm test && npm run typecheck` — expect PASS.
- [ ] **Step 6: Manual check**: `npm run dev`, open the token URL, preview renders escalator; `curl` with `x-studio-token` to `POST /api/project/close` then `/api/project/open {"name":"escalator"}` — preview comes back, editing a project file still hot-reloads.
- [ ] **Step 7: Commit** `studio: runtime project host (open/close/list projects)`.

### Task 2: New project from template (server)

**Files:**
- Create: `studio/templates/empty/` → `package.json`, `studio.json`, `tsconfig.json`, `src/index.ts`, `src/Root.tsx`, `src/studio-entry.ts`, `src/scenes.ts`, `src/Video.tsx`, `scripts/render.mjs`, `scripts/still.mjs`, `scripts/gpu-check.mjs`, `scripts/render-lib.mjs`, `public/.gitkeep`
- Modify: `studio/server/projects.ts`, `studio/server/git.ts`, `studio/server/index.ts`
- Test: `studio/server/projects.test.ts`, `studio/server/git.test.ts`

**Interfaces:**
- Consumes: `PROJECT_NAME`, `ProjectHost.open` (Task 1).
- Produces:
  - `git.ts`: `export async function commitPaths(repoDir: string, paths: string[], message: string): Promise<string | null>` (add + pathspec commit, no trailer, null when nothing changed).
  - `projects.ts`: `export async function createProject(o: { repoDir: string; projectsDir: string; templateDir: string; name: string; title: string; install: (repoDir: string) => Promise<void> }): Promise<{ ok: true; commit: string | null } | { ok: false; error: string }>` — refuses invalid/existing name; copies template replacing `__NAME__`, `__TITLE__`, `__COMPOSITION_ID__` (PascalCase of name) in text files; runs `install`; commits `projects/<name>` + `package-lock.json` as `studio: new project <name>`.
  - HTTP `POST /api/project/new {name, title?}` → busy check → `createProject` (install = `npm install --no-audit --no-fund` at repo root) → `host.open(name)`.
- Template content: `studio.json` per Global Constraints with `compositionId: "__COMPOSITION_ID__"`, scripts `{render:"render", still:"still", typecheck:"typecheck"}`; `package.json` name `__NAME__`, same scripts and dependency list as `projects/escalator/package.json`; `Root.tsx` takes fps/size/duration **from the manifest**; `Video.tsx` = Remotion `ThreeCanvas` with a perspective camera at `[0, 1.6, 6]` looking at origin, one directional key light + ambient, background `#0e0f11`, honouring `StudioInputProps` and `StudioProvider` like escalator's `Video.tsx`; scripts are copies of escalator's with `"Escalator"` replaced by reading `compositionId` from `studio.json`.

- [ ] **Step 1: Failing tests**:
  - `createProject` in a tmp git repo (fake `install`): creates files, `studio.json` passes `validateManifest`, has `durationInFrames: 300`, `fps: 30`, `width: 1920`, `height: 1080`, `compositionId: 'BridgeDemo'` for `bridge-demo`; no `__` placeholders left anywhere; commit message `studio: new project bridge-demo` with no `Studio-Turn`.
  - Existing folder → `{ok:false}`; `Bad Name` → `{ok:false}`; template dir untouched.
  - `commitPaths` commits only the listed paths (an unrelated dirty file stays uncommitted).
- [ ] **Step 2: Run** the tests — FAIL.
- [ ] **Step 3: Implement** template, `commitPaths`, `createProject`, route.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — PASS.
- [ ] **Step 5: Real check** (then delete the folder and revert its commit with `git revert`): create `projects/tmp-check` through the route, then `npm run typecheck` (root, covers it), `cd projects/tmp-check && npm run still -- --frame=0 --out=out/x.png` → `DONE`. Confirm whether `npm install` was actually needed and leave a comment in `createProject` saying so.
- [ ] **Step 6: Commit** `studio: create new projects from an empty template`.

### Task 3: Assets (server)

**Files:**
- Create: `studio/server/assets.ts`, `studio/server/assets.test.ts`, `studio/server/lfs.ts`, `.gitattributes` (repo root)
- Modify: `studio/server/index.ts`, `studio/shared/tags.ts`, `studio/server/prompt.ts`, `studio/server/prompt.test.ts`, `studio/src/chat/useChat.ts` (`tagLabel`)

**Interfaces:**
- Produces (`assets.ts`):
  - `export type AssetKind = 'audio' | 'image' | 'other';`
  - `export type AssetInfo = { path: string; kind: AssetKind; size: number };` (`path` relative to `public/`, posix)
  - `export function classifyAsset(name: string): AssetKind`
  - `export function sanitizeAssetName(name: string): string | null` — basename only, lowercased, `[^a-z0-9._-]` → `-`, must keep an allowed extension; null otherwise.
  - `export async function listAssets(projectDir: string): Promise<AssetInfo[]>` (skip dotfiles)
  - `export async function resolveAsset(projectDir: string, rel: unknown): Promise<string | null>` — realpath stays under `<project>/public/`.
  - `export async function addAsset(projectDir: string, name: string, body: NodeJS.ReadableStream, maxBytes = 200 * 1024 * 1024): Promise<{ ok: true; path: string } | { ok: false; error: string }>` — writes to a temp file then renames; aborts and deletes past `maxBytes`.
  - `export async function renameAsset(projectDir: string, rel: string, newName: string)` / `deleteAsset(projectDir: string, rel: string)` → same result shape.
- `lfs.ts`: `export async function hasGitLfs(repoDir: string): Promise<boolean>` (`git lfs version` exits 0).
- `.gitattributes`: `projects/*/public/audio/** filter=lfs diff=lfs merge=lfs -text` and the same for `images/**`.
- HTTP: `GET /api/assets`, `GET /api/assets/file?path=` (headers `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`), `POST /api/assets?name=` (raw stream, not `express.json`), `POST /api/assets/rename {path,newName}`, `POST /api/assets/delete {path}`. Changes refused while busy. After a change: if `hasGitLfs`, `commitPaths(repoDir, [<project>/public], 'studio: add asset audio/x.mp3')` (rename/delete wording likewise); else respond `{ ok: true, warning: 'Git LFS is not installed, so this asset was saved but not committed. Install it with: sudo apt install git-lfs' }`. Broadcast `{ type: 'assets-changed' }`.
- Tag: `| { kind: 'asset'; path: string }` (path relative to project, e.g. `public/audio/x.mp3`); `buildPrompt` lists it as `Asset: public/audio/x.mp3 (use staticFile("audio/x.mp3"))`; `tagLabel` → file basename.

- [ ] **Step 1: Failing tests** (`assets.test.ts`, tmp project dir):
  - `sanitizeAssetName`: `'../../x.mp3'`→`'x.mp3'`, `'.git/x.png'`→`'x.png'`, `'My Song (1).MP3'`→`'my-song--1-.mp3'`, `'ü.wav'`→`'-.wav'`, `'x.exe'`→null. *(Review Focus 3)*
  - `addAsset` puts `song.mp3` at `public/audio/song.mp3` and `logo.png` at `public/images/logo.png`; second `song.mp3` → `song-2.mp3`; stream over `maxBytes` (test with `maxBytes=10`) → `{ok:false}` and no file left.
  - `resolveAsset` rejects `'../studio.json'`, absolute paths, and a symlink in `public/` pointing outside.
  - `listAssets` returns kinds and sizes, skips `.gitkeep`.
  - `renameAsset` keeps the folder and re-sanitises; `deleteAsset` removes; both reject paths outside `public/`.
  - `prompt.test.ts`: an asset tag yields the `staticFile("audio/x.mp3")` line.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** modules, routes, tag.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — PASS.
- [ ] **Step 5: Commit** `studio: assets API (list, upload, rename, delete) with LFS-aware commits`.

### Task 4: Chat attachments (server)

**Files:**
- Create: `studio/server/attachments.ts`, `studio/server/attachments.test.ts`
- Modify: `studio/server/agent.ts`, `studio/server/session.ts`, `studio/server/session.test.ts`, `studio/server/index.ts`

**Interfaces:**
- Produces (`attachments.ts`):
  - `export type Attachment = { id: string; name: string; kind: 'image' | 'pdf' | 'text'; mediaType: string; data: Buffer };`
  - `export function classifyAttachment(name: string, bytes: Buffer): { ok: true; kind: Attachment['kind']; mediaType: string } | { ok: false; error: string }` — by magic bytes for png/jpeg/gif/webp/pdf; otherwise text if `new TextDecoder('utf-8', { fatal: true })` succeeds and size ≤ 300 KB; limits per Global Constraints; error copy `Claude can't read .<ext> files` / `<name> is too large (max N MB)`.
  - `export class AttachmentStore { put(name: string, bytes: Buffer): { ok: true; id: string } | { ok: false; error: string }; take(ids: string[]): Attachment[] /* removes them; throws on unknown id or >10 files or >30 MB total */ }` — entries expire after 30 min.
  - `export function toContentBlocks(text: string, atts: Attachment[]): ContentBlock[]` — text block first, then image (`base64`), document (`application/pdf`, base64), text (`<file name="…">…</file>`) blocks.
- `agent.ts`: `RunAgentOptions.prompt` becomes `string | ContentBlock[]`; for arrays pass the SDK an async iterable yielding one `SDKUserMessage` (`{ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, session_id: '' }` — confirm field names against the installed SDK types).
- `session.ts`: `ClientMsg` ask gains `attachments?: string[]`; `Session` takes `attachments: AttachmentStore` in options; `ask` calls `take` before running (error → `{type:'error'}` and no turn).
- HTTP: `POST /api/attachments?name=` raw body, limit 20 MB → `{ id }` or `400 { error }`.

- [ ] **Step 1: Failing tests**: classification of a PNG header, a PDF header, UTF-8 text, invalid UTF-8 binary (refused `.bin`), oversize image (> 5 MB) refused, text > 300 KB refused; `take` with 11 ids throws; unknown id throws; `take` removes entries; `toContentBlocks` order and shapes; `session.test.ts`: an ask with attachments passes an array prompt to the fake `runAgent`, an ask with an unknown id sends `error` and never calls `runAgent`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — PASS.
- [ ] **Step 5: Commit** `studio: chat attachments sent to Claude as content blocks`.

### Task 5: Undo last Claude change (server)

**Files:**
- Modify: `studio/server/git.ts`, `studio/server/git.test.ts`, `studio/server/session.ts`, `studio/server/session.test.ts`

**Interfaces:**
- Produces: `GitUndo.lastUndoableTurn(): Promise<string | null>` — newest commit touching `scopeDir` with a `Studio-Turn` trailer that has no later `This reverts commit <sha>` commit; `ClientMsg` gains `{ type: 'undo-last' }` → finds it and runs the existing `undo(sha)`; none → `{type:'notice', message:'There is no Claude change to undo.'}`.

- [ ] **Step 1: Failing tests** (`git.test.ts`, tmp repo with two project folders):
  - two turns in scope → returns the newer; after reverting it → returns the older; after both → null.
  - a turn in another project folder only → null for this scope. *(Review Focus 5)*
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npm test && npm run typecheck` — PASS.
- [ ] **Step 5: Commit** `studio: undo-last walks back Claude turns in the open project`.

### Task 6: Menu bar, dialogs and project switching (UI)

**Files:**
- Create: `studio/src/menu/menuModel.ts`, `studio/src/menu/menuModel.test.ts`, `studio/src/menu/MenuBar.tsx`, `studio/src/menu/dialogs.tsx`, `studio/src/projects/useProject.ts`, `studio/src/projects/Welcome.tsx`
- Modify: `studio/src/App.tsx`, `studio/src/manifest.tsx`, `studio/src/chat/useChat.ts`, `studio/src/styles.css`, `studio/src/preview/Preview.tsx` (reload iframe on project change)

**Interfaces:**
- Consumes: `/api/projects`, `/api/project/{open,new,close}`, `/api/config.project`, WS `project-changed` (Task 1–2), `undo-last` (Task 5), `useRender().startRender` / still (existing).
- Produces:
  - `export type MenuState = { project: string | null; projects: ProjectInfo[]; working: boolean; rendering: boolean };`
  - `export type MenuItem = { id: string; label: string; shortcut?: string; disabled?: boolean; reason?: string; children?: MenuItem[] } | { separator: true };`
  - `export function menuModel(s: MenuState): { label: 'File' | 'Edit' | 'Render' | 'Help'; items: MenuItem[] }[]` — ids: `new-project` (Ctrl+N), `open-project` (children `open:<name>`, Ctrl+O), `add-asset`, `close-project`, `undo-last`, `render`, `render-range`, `still`, `cancel-render`, `about`. Disabled rules: project ops disabled with `reason` while `working || rendering`; `add-asset`, `undo-last`, `render*`, `still` disabled with no project; `cancel-render` enabled only while `rendering`; the open project is marked and disabled in the submenu.
  - `useProject()` → `{ project, projects, open(name), create(name, title), close(), refresh() }`.
  - On WS `project-changed`: dispatch `PROJECT_CHANGED`, clear chat items, clear tags, reset frame to 0, reload preview iframe; `ManifestProvider` renders `<Welcome/>` when `/api/config.project` is null instead of erroring.
- About dialog copy: "Studio <version> — an editor for code-driven Remotion videos with Claude." plus open project name and path, Remotion version (both from a new `GET /api/about` → `{ studio, remotion, project, projectPath }`, add the route here).

- [ ] **Step 1: Failing tests** in `menuModel.test.ts`: the four menus in order; with `working: true` `new-project`/`open-project`/`close-project` are disabled with a reason; with `project: null` `add-asset`/`render`/`undo-last` disabled; `cancel-render` only enabled while rendering; submenu lists every project and disables the open one.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** model, components (click to open, outside-click/Escape to close, arrow keys move, Enter activates), dialogs (New project validates `PROJECT_NAME` live; Render range accepts `a-b` frames and calls `startRender({frames})`), wiring.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — PASS.
- [ ] **Step 5: Manual check** (`npm run dev`): File → New project `menu-check` → preview shows the empty scene; File → Open → escalator returns with the escalator manifest; Close shows Welcome; Help → About shows versions. Delete `projects/menu-check` afterwards via `git revert` of its commit.
- [ ] **Step 6: Commit** `studio: menu bar, project dialogs and welcome screen`.

### Task 7: Chat attachments (UI)

**Files:**
- Create: `studio/src/chat/attachments.ts`, `studio/src/chat/attachments.test.ts`, `studio/src/chat/AttachmentCards.tsx`
- Modify: `studio/src/chat/ChatPanel.tsx`, `studio/src/chat/useChat.ts`, `studio/src/styles.css`

**Interfaces:**
- Consumes: `POST /api/attachments` and `ask.attachments` (Task 4).
- Produces:
  - `export type Pending = { key: string; name: string; size: number; kind: 'image' | 'pdf' | 'text'; previewUrl?: string; blob: Blob };`
  - `export function checkPending(list: { name: string; size: number; type: string }[]): { accepted: number[]; errors: string[] }` — pure; applies count/total/type limits; images over 5 MB are *accepted* (they will be downscaled).
  - `export async function downscaleImage(blob: Blob, maxBytes = 5 * 1024 * 1024): Promise<Blob>` — canvas re-encode to JPEG, halving the long side until under `maxBytes`.
  - `useChat().ask(text, tags, attachments: Pending[])` uploads each (downscaled first) then sends `{type:'ask', text, tags, attachments: ids}`; `ChatItem` user gains `attachments?: { name: string; kind: string; previewUrl?: string }[]`.
- UI: 📎 Attach button (hidden `<input type=file multiple>`), drop onto the whole chat panel (highlight while dragging), paste of image clipboard items into the textarea; cards with ✕ above the input; thumbnails/cards in the sent user bubble; refused files show an inline error line under the input.

- [ ] **Step 1: Failing tests** for `checkPending`: 11 files → 10 accepted + error; a `.zip` → error `Claude can't read .zip files`; a 12 MB `image/png` accepted *(Review Focus 4)*; a 25 MB pdf → error; totals over 30 MB (excluding downscalable images, counted at 5 MB) → error.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**. **Step 4: Run** `npm test && npm run typecheck` — PASS.
- [ ] **Step 5: Manual check**: paste a screenshot, attach a `.txt`, ask "what is in these files?" — Claude describes both; a 12 MB PNG gets sent.
- [ ] **Step 6: Commit** `studio: attach, drop and paste files into the chat`.

### Task 8: Left tabs and Assets panel (UI)

**Files:**
- Create: `studio/src/left/LeftTabs.tsx`, `studio/src/assets/AssetsPanel.tsx`, `studio/src/assets/assetsApi.ts`, `studio/src/assets/group.ts`, `studio/src/assets/group.test.ts`
- Modify: `studio/src/App.tsx`, `studio/src/menu/MenuBar.tsx` (`add-asset` opens the file picker and switches to Assets), `studio/src/styles.css`

**Interfaces:**
- Consumes: assets HTTP API and `assets-changed` (Task 3); asset tag (Task 3); `addTag` (existing).
- Produces:
  - `export function groupAssets(list: AssetInfo[]): { audio: AssetInfo[]; image: AssetInfo[]; other: AssetInfo[] }` (each sorted by path).
  - `assetsApi`: `listAssets(): Promise<AssetInfo[]>`, `uploadAsset(file: File): Promise<{ path: string; warning?: string }>`, `renameAsset(path, newName)`, `deleteAsset(path)`, `assetUrl(path): string`.
  - `LeftTabs` with tabs `Chat | Assets`, selected tab in `localStorage['studio.leftTab']` (wrapped in try/catch).
- Panel per spec: + Add asset, drop zone, groups Audio/Images/Other, size, audio duration + ▶ (via `<audio>` metadata), image thumbnail + dimensions (via `<img>` natural size), ⋯ menu Rename / Delete (confirm in an in-app dialog, not `window.confirm`) / Ask Claude to use it (adds `{kind:'asset', path:'public/'+path}` tag and switches to Chat). Upload warnings (LFS) shown as a dismissible notice.

- [ ] **Step 1: Failing test** `group.test.ts`: groups and sorts a mixed list.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**. **Step 4: Run** `npm test && npm run typecheck` — PASS.
- [ ] **Step 5: Manual check**: add an mp3 and a png via menu and drop; play the mp3; rename; Ask Claude to use it → chip appears in Chat; delete with confirm; LFS warning shows (git-lfs not installed here).
- [ ] **Step 6: Commit** `studio: assets tab in the left column`.

### Task 9: Docs

**Files:**
- Modify: `README.md`, `CLAUDE.md`

- [ ] **Step 1:** README: menu, projects, assets (LFS install note), attachments and limits. CLAUDE.md layout: `studio/templates/empty` (template, not a workspace; keep its scripts in sync with escalator's by hand), new server modules, `ProjectHost` owns per-project state.
- [ ] **Step 2: Run** `npm test && npm run typecheck` — PASS.
- [ ] **Step 3: Commit** `docs: Studio menu, projects, assets and attachments`.
