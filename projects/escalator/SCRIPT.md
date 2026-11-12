# Escalator video: rewrite notes

Narration lives in `public/captions/en.srt` and `uk.srt`. These are the recording scripts, and they have the same 54 cues and timings as before. Animation timing, camera keys and highlight windows are unchanged.

## Topic and value
- **Value:** teach. A familiar object has a hidden mechanism that is easy to see once it's opened up.
- **Emotion:** awe, from a "never-seen" view. The step that goes upside down underneath you.
- **Pitch:** "Why escalator steps never tilt, and where they go when you can't see them."

## Packaging (to be tested)
Titles:
1. Why Escalator Steps Never Tilt
2. The Escalator Trick Hiding Under Your Feet
3. Where Does an Escalator Step Go?

Thumbnail concepts (different focal points):
1. **Novelty:** one step upside down beneath the working run, with a yellow arrow and the text "UPSIDE DOWN?".
2. **Moment:** cutaway of the truss with the blue and green tracks splitting on the incline, and a foot above it.
3. **Scale:** the whole exposed truss from the side, with a single highlighted step.

## Hook (0-40 s, must work muted)
- 0-5 s: the question, with the first shot matching the thumbnail (a flat step on a moving staircase). Suggested on-screen text: "Why don't the steps tilt?"
- 5-10 s: plot promise and teaser for the end ("one step rides a loop you never see").
- 10-17 s: three questions as an open loop (pulls / guides / keeps you safe).
- 18-40 s: the cladding peels off and the truss is revealed. This is the first payoff of the packaging.
- Do not open with a greeting or a subscribe ask.

## Structure (setup / tension / payoff)
| Cycle | Time | Setup | Tension | Payoff |
|---|---|---|---|---|
| Outer | 0-300 s | How can steps stay flat while the staircase moves? | Three questions | Step loop at 232 s |
| 1. What pulls it | 40-92 s | Step, wheels, chains | A chain only pulls and can't keep a step level | The tracks lead into cycle 2 |
| 2. What guides it | 92-125 s | Two tracks, two wheel sets | Rear track drops on the incline | The trick: level steps become a staircase |
| 3. Drive and tension | 125-200 s | Motor, gearbox, shaft, springs | Force and speed trade-offs, handrail sync | Steps and handrail move as one |
| 4. Safety | 200-232 s | Comb plates | "Remember the grooves?" | The grooves from 45 s pay off here (open loop closed) |
| Final payoff | 232-256 s | Ride one step | Wrap around the top | Upside down under the run, then flip at the bottom |
| Epilogue | 256-300 s | Cousins | Same principle in new shapes | "Look down" ending, answered but open |

Planted and paid off: the grooves are mentioned at 45 s and again at the comb plate (205 s). The two tracks are introduced at 92 s and the loop at 232 s ties everything together.

## Next video hook
Pick ONE specific follow-up (for example "How escalators stop safely") and put it in the end card.

## Animation changes (src/timeline.ts, src/Main.tsx)
Scene boundaries, cue timings, all other camera keys and all part ids are unchanged, so captions stay in sync.
- **Hook tease, 5.2-9.6 s:** the camera drops over the balustrade and follows one highlighted step riding up from the landing. This pays off the "stay for the end" promise in the first 10 seconds. It uses its own step (`TEASE_INDEX`), separate from the finale step (`FOLLOW_INDEX`), and Main.tsx hides whichever one is active (`followIndexAt(t)`).
- **Ending, 293-300 s:** the last camera key now descends onto the grooved treads, matching "look down. The trick is under your feet". It used to end on a high aerial shot.
- **Camera path:** 15 long moves (9, 18, 86, 93, 103, 113, 125, 135, 160, 169, 178 and 188 s, plus 256, 262 and 268 s in the cousins scene) now follow a curved dolly arc instead of a straight eased line. The camera bows outward by a small offset mid-move (`ARC` in `src/timeline.ts`) and returns exactly to the next key, so every key position, timing and scene boundary is unchanged. I checked the mid-move frame of each arc in draft stills, and none clips into geometry. To tune a move, edit its offset in `ARC` (x/y/z, +z is toward the viewer).
- **Camera distance (studio.json `camera.keys`, 241-275 s):** I replaced the three keys here (0.5, 1.437, 2.991) with a gentler curve: 0.8 during the step ride (241 s), 0.9 at 253 s, then 1.2 / 1.4 / 1.4 / 1.8 at 256 / 262 / 268 / 275 s for the cousins. Distance multiplies the camera offset from its target and is linear between keys. Don't go above about 1.5 at 256-268 s, because the camera then moves into the main escalator's beam. Keys before 241 s and from 283.6 s on are your manual values and are unchanged.
- Highlight windows already fit the new cue text, so they are unchanged.
- Not done: hard cuts between shots, and burn-in captions (`captions.burnIn` in studio.json) for muted viewing.

## Editing and sound notes
- If visual variety is wanted, use the highlight windows and add on-screen text per scene.
- Voice clips in `audio-tracks.json` still point to the previous generated narration and no longer match the text. Replace them with your own recordings per cue.
- `add-sfx` can add accents (comb plate click, emergency stop) once the voice is placed.

## Recording tips
- Read each cue inside its window. The tightest ones are cue 2 (4.8 s) and cue 34 (4.8 s).
- Pause briefly at the "..." between cues 44 and 45.
