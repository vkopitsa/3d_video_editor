---
name: escalator-sfx
description: Escalator-video specifics for sound effects: the existing ElevenLabs flow, current sfx- tracks and clip ids, timing facts and an example cue. Use together with the global add-sfx skill whenever adding, replacing or re-timing an SFX, ambience or loop in the escalator project.
---

# Escalator SFX specifics

Use together with the global `add-sfx` skill; this only adds what is specific to this project.

- **Timing:** 30 fps, 9000 frames (300 s). Do not touch `src/timeline.ts`, scene boundaries in `studio.json`, or `public/captions/*.srt`.
- **Flow:** reuse the ElevenLabs flow "Escalator sound effects" (`eIhhiMbgRdyfSP3zwQdL`) if it is still available, otherwise create one.
- **Captions:** `public/captions/en.srt` (and `uk.srt`). Example cue: the emergency stop is mentioned at 3:36, so frame 6480.
- **Existing SFX tracks** in `audio-tracks.json` (clip ids are `<track id>-<n>`): `sfx-ambience`, `sfx-chain`, `sfx-motor`, `sfx-estop` (clip `sfx-estop-0`, `audio/sfx-estop-a.mp3`, from 6480, 90 frames, volume 0.6), `sfx-handrail`, `sfx-comb`. Check them so a new clip does not fight a neighbour in the same scene.
- **Loops:** the 20 s ambience loop (`sfx-ambience`) is 15 clips of 600 frames starting at frame 0, volume 0.15.
- **Example prompt:** "Rubber handrail belt gliding over rollers, soft continuous friction hum with faint squeak".
- Leave the `voice-en` clips and any `volumeKeys` the user set in Studio alone.
- Check that the clip ends at or before frame 9000.
