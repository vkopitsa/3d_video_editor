# Video monorepo: Remotion + Three.js project with Studio

A Remotion + Three.js video project (`projects/escalator`) and **Studio** (`studio/`), a browser editor for it.
Studio previews the video, lets you click parts of the 3D scene (or timeline scenes and ranges) to tag them, and
sends the tags with a plain-language request to a Claude agent that edits the project code. Every change is a
git commit you can undo.

```
packages/contract   shared types (manifest, pick/hover events, <Part>)
projects/escalator  the video: composition, scenes, render and still scripts
studio/             the editor: Express + ws server, Vite React UI, Claude Agent SDK chat
```

## Setup

```sh
npm install
claude login        # Studio uses your own Claude Code login (no API key)
```

Requirements: Node 22+, git, Google Chrome at `/usr/bin/google-chrome` (or set `CHROME=/path/to/chrome`) for
stills and renders, and ffmpeg with NVENC for the final MP4.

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
`STUDIO_HOST` (default 127.0.0.1), `STUDIO_PROJECT` (default `../projects/escalator`), `STUDIO_MODEL`.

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
