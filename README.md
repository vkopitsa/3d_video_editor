# Video monorepo: Remotion + Three.js project with Studio

A Remotion + Three.js video project (`projects/escalator`) and **Studio** (`studio/`), a browser editor for it.
Studio previews the video, lets you click parts of the 3D scene (or timeline scenes and ranges) to tag them, and
sends the tags with a plain-language request to a Claude agent that edits the project code. Every change is a
git commit you can undo.

```
packages/contract   shared types (manifest, pick/hover events, <Part>)
projects/escalator  the video: composition, scenes, render and still scripts
studio/             the editor: Express + ws server, Vite React UI, Claude Agent SDK chat
escalator-src/      the original (pre-realism) escalator source, kept for reference
docs/superpowers/   design spec and implementation plan
```

## The escalator video

A 5:00, 1920×1080, 30 fps explainer of how an escalator works, built entirely in code (Remotion +
`@remotion/three` / React Three Fiber, three.js). It walks through the truss, steps, step chain, drive,
sprockets, tension carriage and handrail across 9 scenes. Ukrainian subtitles are in
`projects/escalator/public/captions/uk.srt`. The timing is fixed, so the subtitles stay in sync.

Realism pass (`projects/escalator/src/look/`):

- PBR materials: brushed stainless cladding, die-cast aluminium steps with grooves, oily chain links,
  rubber handrail, glass balustrades (procedural, seeded maps; world-scale box-projected UVs)
- HDRI environment (Dresden Station Night, CC0), ACES tone mapping
- Soft VSM shadows (1024 draft / 4096 final), N8AO ambient occlusion
- Depth of field driven by the camera path, bloom and a filmic grade

Every frame is a pure function of the frame number, so renders are deterministic and can be split into
parallel chunks. A full final-quality render takes about 13 minutes on an RTX 3060.

## Setup

```sh
npm install
claude login        # Studio uses your own Claude Code login (no API key)
```

Requirements: Node 22+, git, Git LFS, installed and set up with `git lfs install` (for asset commits, see [Assets](#assets)), Google Chrome at
`/usr/bin/google-chrome` (or set `CHROME=/path/to/chrome`) for stills and renders, and ffmpeg with NVENC for the final
MP4.

## Run Studio

```sh
npm run dev
```

The terminal prints a URL with a one-time token, for example:

```
Studio: open http://localhost:5179/?token=3f9c...
```

**Open exactly that URL.** The token changes on every start (set `STUDIO_TOKEN` to keep it fixed). A tab opened
without it, or left open across a restart, shows "Session token missing or expired — open the URL printed in the
terminal".

Settings (environment variables): `STUDIO_PORT` (default 5179), `STUDIO_PREVIEW_PORT` (default port + 1),
`STUDIO_HOST` (default 127.0.0.1), `STUDIO_PROJECT` (project opened at startup, default `../projects/escalator`;
switch projects from the File menu), `STUDIO_MODEL`.

## Menus and projects

The menu bar has File, Edit, Render and Help. Ctrl+N (new project) and Ctrl+O (open project) are global shortcuts.
Ctrl+Z is left to text editing.

- **New project…** creates `projects/<name>` from `studio/templates/empty/`: 1920×1080, 30 fps, 10 s, one scene and no
  parts. It runs `npm install` at the repo root, commits `studio: new project <name>` and opens the project. Names are
  lowercase letters, digits and dashes, starting with a letter (2–40 characters).
- **Open project** lists the folders in `projects/` that contain a `studio.json`. Only those can be opened.
- **Close project** shows the welcome screen. Agent, render and asset actions need an open project.
- **Undo last Claude change** (Edit) reverts the newest agent turn in the open project that has not been reverted yet.
  Repeat it to go further back. There is no redo. A conflicting revert is aborted with a message.
- **Render** menu: Render video, Render range…, Final still (current frame) and Cancel render. These run the same
  scripts as the toolbar buttons.

Switching, creating or closing a project, starting a render and changing assets are refused while an agent turn is
running, a render is running, or `renders/.render.lock` names a live process in **any** `projects/*` (the GPU is
shared). The menu greys these out and says why.

## Assets

The **Assets** tab lists the open project's `public/` files as Audio, Images and Other, with size, duration or
dimensions, and previews. Add files with **+ Add asset** or by dropping them on the tab (or File ▸ Add asset…).

- Audio (`mp3 wav ogg m4a aac flac`) goes to `public/audio/`. Images (`png jpg jpeg webp gif svg`) go to
  `public/images/`. Other types are refused.
- Maximum 200 MB per file. Names are lowercased, characters outside `a-z 0-9 . _ -` become `-`, and a name already in
  use gets `-2`, `-3`, and so on.
- Per file: **Rename**, **Delete** (with confirmation) and **Ask Claude to use it**. Claude wires an asset into the
  video only when you ask.
- Each add, rename and delete is one commit with no `Studio-Turn:` trailer, so Undo does not revert it.

Assets are stored with Git LFS (`.gitattributes` tracks `projects/*/public/audio/**` and `images/**`). Asset commits
need LFS installed **and** set up (`git lfs install` configures the filter that turns files into LFS pointers;
installing the package alone is not enough):

```sh
sudo apt install git-lfs
git lfs install
```

Until both are done, an added, renamed or deleted asset is still saved, but not committed, and Studio shows a warning.
Claude's turns, checkpoints and Undo also leave `public/audio/` and `public/images/` uncommitted then, so no raw media
lands in history. The next asset change after LFS is set up commits everything under `public/`. The existing escalator HDR is not
migrated.

## Captions

Edit → Captions… manages captions per language. Files live in `public/captions/<lang>.srt` (so the video can
load them with `staticFile`) and `studio.json` lists them: `"captions": {"languages": ["uk"], "active": "uk", "burnIn": false}`.
The dialog adds and removes languages (optionally copying another language's timings), edits cues, imports SRT/VTT,
exports SRT/VTT, picks the active language (shown on the timeline) and toggles **Burn into video**, which makes
the project render `<Captions>` from `@studio/contract` (white text on a dark box, bottom centre). "Ask chat" puts a
translate/create request in the chat input. Changes are committed without a `Studio-Turn` trailer and are blocked
while Claude or a render is busy. The old `subtitles` manifest field is still read when `captions` is absent.

## Caption voice-over (text to speech)

Each caption language row on the timeline has a nested "Voice (lang)" row: an ordinary audio track (`voice-<lang>` in
`audio-tracks.json`) with one clip per caption cue, placed at the cue start. Right-click a caption cue for "Generate voice" or
"Import audio file..." (attach a file you made elsewhere, e.g. downloaded from elevenlabs.io). The voice row header has
"Generate missing", "Regenerate all" and a settings button. Generated files are saved as `public/audio/voice-<lang>-<n>.wav|mp3`.

- **Local (default, free):** macOS `say` (the voice for the caption language is chosen automatically, e.g. Lesya for `uk`), or
  `espeak-ng` on other systems (install it yourself).
- **ElevenLabs (paid credits):** set `ELEVENLABS_API_KEY` in the environment before `npm run dev`, or enter the key in the voice
  settings dialog (write-only; stored per user in `~/.config/studio/tts.json`, mode 0600, never in the project or in git).
  The environment variable wins. Every generated cue spends credits.

## MCP servers

Edit → MCP Servers… adds, edits, enables and deletes MCP servers for the Claude agent of the open project. Two kinds:
stdio (`command`, `args`, `env`; runs a local command with your user's privileges) and http/sse (`url`, `headers`).
Names use letters, digits, `_` and `-`. Configs live outside the project, in
`${XDG_CONFIG_HOME:-~/.config}/studio/mcp/<key>.json` (`STUDIO_CONFIG_DIR` overrides the base; key = first 16 hex of the
sha256 of the project's real path), dirs 0700, file 0600, since env and header values can be secrets. Access to it counts
as outside the project, so the agent needs approval; `.studio` paths stay denied as defense in depth. An old
`<project>/.studio/mcp.json` is migrated automatically. Env and header values are masked in the UI; leaving a masked value unchanged keeps the stored secret.
Enabled servers are passed to the agent on each turn. Every `mcp__<server>__*` tool call needs your approval, unless
you mark that server **trusted**, which auto-allows all of its tools. Changes are blocked while Claude or a render is busy.

## Chat attachments

Attach files to a chat message with 📎 Attach, drag and drop, or paste (for screenshots). They go to Claude with that
one message only and are never saved to the project.

| Type | Limit |
| --- | --- |
| PNG, JPEG, GIF, WebP | 5 MB each (larger images are downscaled in the browser before sending) |
| PDF | 20 MB |
| Text (UTF-8, e.g. `txt md json csv srt ts`) | 300 KB |

At most 10 files and 30 MB per message. Other types are refused with "Claude can't read .<ext> files". Attachments
are not sent again on later turns.

### Security model

- The project's code (which the agent edits) only runs in the **preview**, an iframe served from a second port
  (`http://127.0.0.1:5180`) with `sandbox="allow-scripts"`. It has an opaque origin, so it cannot read the
  token, cookie or storage, and the server refuses its API and WebSocket calls. The preview talks to the editor
  through `postMessage` only.
- Studio never loads project modules in its own Node process: it reads `studio.json` and the subtitles as files.
- The agent edits project files freely; shell commands, installs, edits to `package.json` / `scripts/`, and
  anything outside the project need your approval. Approval cards show the full command, diff or file content.
- Only one agent turn or render runs at a time.

## Checks

```sh
npm test            # all unit tests (vitest)
npm run typecheck   # tsc --noEmit in every workspace (studio, projects/escalator, packages/contract)
```

Headless browser checks (server running; pass the token URL): `studio/scripts/verify-isolation.mjs`
(sandbox proof), `verify-tags.mjs`, `verify-preview.mjs`, `verify-hmr.mjs`, `acceptance.mjs`.

## Render and stills

Run these from `projects/escalator` (the Studio buttons run the same scripts):

```sh
npm run still -- --frame=4590 --out=out/frame.png        # one frame, final quality
npm run render                                            # full video -> renders/escalator-final.mp4
npm run render -- --frames=0-299 --quality=draft --out=renders/clip.mp4
```

Output protocol: `PROGRESS n/m`, then `DONE <path>` or `FAILED <reason>`. Renders are resumable: finished
chunks are reused when you run the same command again.

The Studio **Render** button writes `renders/studio-<timestamp>.mp4` (a range render is
`renders/studio-frames-<a>-<b>-<timestamp>.mp4`), so it never touches a CLI render's output. Studio refuses to
start while `renders/.render.lock` names a live process (a CLI render is running).

### GPU flags

Stills and renders need real GPU WebGL (the NVIDIA GPU, not SwiftShader). They launch Chrome with
`--use-angle=vulkan --enable-features=Vulkan --ignore-gpu-blocklist` and refuse to run if Chrome reports a
non-NVIDIA renderer. Check with `node scripts/gpu-check.mjs`; use `--gl=<backend>` (or `STILL_GL`) to try another
backend. The same flags are used by the headless verify scripts; add `SOFTWARE=1` to `verify-preview.mjs` to
use SwiftShader instead (slow). Video encoding uses `h264_nvenc`.
