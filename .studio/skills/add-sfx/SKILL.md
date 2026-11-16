---
name: add-sfx
description: Add a new sound effect (SFX) to a Studio video project. Generate it with ElevenLabs sound effects, save it in public/audio, and place it on its own track in audio-tracks.json, timed to a scene or caption. Use when asked to add, replace or re-time an SFX, ambience or loop.
---

# Add a sound effect

Sound effects are ordinary audio clips on tracks in `audio-tracks.json`. `src/AudioTracks.tsx` renders them with Remotion `<Audio>` inside `<Sequence>`, so playback is a pure function of the frame. Do not add audio any other way: no `Date.now`, no runtime-generated audio, no `<Audio>` outside `AudioTracks`.

Do not touch camera keys or highlight windows (`src/timeline.ts`, if the project has one), scene boundaries in `studio.json`, or `public/captions/*.srt`. Place the SFX to fit the existing timing, never the other way round.

## 1. Pick the timing

- Read `fps` and `durationInFrames` from the project's `studio.json`; `frame = round(seconds * fps)`.
- Take the window from `studio.json` scenes, or from cue times in `public/captions/<lang>.srt`.
- Existing SFX tracks are listed in `audio-tracks.json` (ids start with `sfx-`). Check them so the new clip does not fight a neighbour in the same scene.
- If the project has its own SFX skill (for example `escalator-sfx`), read it too for its flow, track conventions and timing facts.

## 2. Generate with ElevenLabs

The ElevenLabs MCP tools (`mcp__elevenlabs-hosted__*`) are deferred. Load them first with ToolSearch, for example `select:mcp__elevenlabs-hosted__creative_add_flow_node,mcp__elevenlabs-hosted__creative_run_flow_nodes,mcp__elevenlabs-hosted__creative_get_flow_run_status,mcp__elevenlabs-hosted__creative_update_flow_nodes`.

- Node type `sfx`, model `eleven_text_to_sound_v2`.
- Reuse the project's existing SFX flow (named in its project skill, if any) when it is still available, otherwise create one with `creative_create_flow`. Pass the same `flow_id` to every call.
- **Always set the duration up front.** `creative_generate_in_flow` has no duration parameter and the default take is only about 0.5–1 s. Instead create the node with `creative_add_flow_node` and `model_parameters`, then start it with `creative_run_flow_nodes`:
  - `duration_seconds`: 0.5–30. Use 10–20 for loops, 2–4 for one-shots.
  - `loop`: `true` for hums, rattles and ambience, `false` for one-shots (stops, clunks).
  - `prompt_influence`: 0–1, default 0.3.
- **Prompts:** short and concrete, one sound per node. Name the sound, texture and space (for example "Rubber belt gliding over rollers, soft continuous friction hum with faint squeak"). Avoid visual or cinematic words. For layered sound, make one node per layer.
- **Cost:** about 17 credits per second of audio per take is a rough guide (a 15 s take was 50). Use `estimate_only` when unsure. Use `generations_count: 2` to keep it cheap. Generating spends the user's credits, so never re-run a node just to retry. Change parameters first, and say so if you re-run.
- **Polling:** poll `creative_get_flow_run_status` with the returned `flow_id` and all `session_ids` until `all_completed`. A concurrency-limit message means "retrying automatically", so keep polling. If one take is still pending, you may use the finished ones and say so.

## 3. Save the file

Download each finished take (signed URLs expire, so do it right away) into `public/audio/`:

```bash
curl -sfL -o public/audio/sfx-<name>-a.mp3 "<content_url>"
```

Name them `sfx-<name>-a.mp3`, `-b.mp3` for alternate takes. Do not overwrite existing files without looking at them first. Check that each file is non-empty.

## 4. Add a track in `audio-tracks.json`

Give each SFX its own track, because clips inside one track should not overlap. Append a track and leave every existing track alone (including the `voice-en` clips and any `volumeKeys` the user set in the Studio):

```json
{
  "id": "sfx-<name>",
  "name": "SFX: <label>",
  "muted": false,
  "volume": 1,
  "clips": [
    { "id": "sfx-<name>-0", "src": "audio/sfx-<name>-a.mp3", "from": 1200, "trimStart": 0, "duration": 150, "volume": 0.3 }
  ]
}
```

- `from` is the start frame, `duration` is the length in frames, `trimStart` is how many frames to skip at the start of the file.
- A loop shorter than the window needs several back-to-back clips (`from` advances by the previous `duration`). Cut the last clip short to end at the window end.
- Clip `id`s and track `id`s must be unique.
- Suggested volumes, relative to the voice at 1.0: ambience 0.15, running machinery 0.3–0.35, accents (stop, clunk) 0.5–0.6. These are guesses, so tell the user to adjust by ear.
- Edit with a small script that appends to the parsed JSON, not by hand-patching. Keep two-space indent and a trailing newline. The Studio also writes this file, so check `git status`/`git diff` first and make sure your change is the only difference you add; git is the backup.

## 5. Check

- `npx tsc --noEmit -p .` passes.
- `audio-tracks.json` still parses and every `src` exists under `public/`.
- The clip ends at or before the project's `durationInFrames` and stays inside its intended scene.
- You cannot hear the result. Say that you did not listen, and ask the user to check levels and loop seams in the Studio.

## Reporting

Give a table of track, source file, placement in seconds and volume. Mention how many credits were spent, which takes were left unused, and the flow URL so the user can swap takes.
