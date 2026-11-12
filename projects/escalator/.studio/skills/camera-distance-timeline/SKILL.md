---
name: camera-distance-timeline
description: Use together with youtube-video whenever camera framing, zoom or distance needs to change. Distance goes in the Studio timeline (studio.json camera.keys), not in code.
---

# Camera distance lives in the timeline

When the youtube-video plan calls for a tighter or wider shot (slow push for tension, snap-in for urgency, wide for scale or isolation), set it with the Camera Distance track in `studio.json`, not by editing camera positions in `src/timeline.ts`.

## Where things live
- **Distance (the zoom level): `studio.json` `camera.keys`.** Each key is `{ "frame": N, "distance": D }`. The user edits this track by hand in the Studio, so treat it as theirs. Change it in place, keep the file's formatting, and never overwrite keys outside the range you were asked to change.
- **Shot composition (where the camera is, what it looks at): `src/timeline.ts` camera keys and the `ARC` dolly offsets.** Leave these alone unless the user asks for a new shot. Do not rework the path just to zoom in or out.

## How distance works
- `distance` multiplies the camera's offset from its look-at target. 1 = the framing as keyed, below 1 = closer, above 1 = further away.
- Allowed range is 0.5 to 3. It is linear between keys and held after the last key, and `heightOffset` and `fov` can be keyed the same way.
- Because it scales the offset, a large value can push the camera through nearby geometry (the main escalator's beam, walls, another part). Render a draft still on every new key and look at it before keeping the value.

## Rules of thumb
- Key frame = `round(seconds * 30)`. Put keys on scene boundaries and cue starts, so the zoom follows the narration.
- Tight (0.5 to 0.9) for a single detail or a step following shot. Normal (1 to 1.5) for explaining a mechanism. Wide (1.8 to 3) for scale, reveals and the ending context.
- Hold the value inside a shot and change it across a cut or a move. A constantly drifting distance (for example one key at 76 s and the next at 241 s) makes every scene between them slowly zoom. Add a hold key at each scene boundary instead.
- Keep changes between adjacent keys moderate. Large jumps in a few seconds read as a zoom stunt and should be used on purpose, for example at the payoff.
- Never change the key frames of keys the user placed, unless asked.

## Check
- `npx tsc --noEmit -p .` and `npm test` still pass.
- `studio.json` still parses and keys are sorted by frame and unique.
- Draft stills (`npm run still -- --frame=N --quality=draft --out=renders/...`) for each changed key and the middle of each changed span show the subject in frame with no clipping. Delete the stills afterwards.
- Say that you did not watch the motion, and ask the user to scrub the timeline in the Studio.
