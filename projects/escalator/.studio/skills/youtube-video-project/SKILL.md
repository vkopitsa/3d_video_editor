---
name: youtube-video-project
description: The youtube-video checklist (topic, packaging, hook, script, editing, shorts) adapted to this project, with camera zoom set through the Studio timeline distance track instead of code.
---

# Make the best YouTube video (project version)

Work in this order. Don't skip ahead: a weak topic can't be saved by editing.

## 1. Topic (earns impressions)
- Small channels win on topic, not fame. Ask: "do my viewers want this *now*?"
- Find proof: outperforming videos from ~10 channels of similar size (<5-10k subs), not giants. Combine two proven angles into one idea.
- Pick topics big channels don't serve. Stay inside one clear audience/niche; narrow is fine. No off-niche trend-hopping.
- Mix evergreen with timely topics.
- Value proposition = entertain, teach or inform. Name it in one sentence.
- Idea filter (both required): (1) strong emotion, ideally awe (record, extreme, never-seen, scale big/small, long effort, big transformation); anger shares well but avoid; sadness shares worst. (2) A big payoff: know the ending before accepting the idea.
- Pitch test: if it can't be explained in 1-3 sentences and get "dope, cool idea", drop it.

## 2. Packaging first (before script)
- Write title + thumbnail concept before anything else. Proceed only at ~90% confidence it gets clicks.
- Borrow proven formulas (e.g. "value concentration": "I tested 500 X"). Show effort/scale ("3 years", "7 days").
- Title: short (~40 chars), title case, simple words, poses an unanswered question (curiosity gap): "Can you blow your own sail?"
- Thumbnail: one focal subject, few words, readable at phone size. Two types: **novelty** (something extreme/bizarre/impossible) or **moment** (split second before a reaction: "what happens next?").
- Make >=3 distinct thumbnail concepts (different composition/focal point, not just colours) and A/B test; keep testing variants of the winner.

## 3. Hook (first 5-20 s; biggest drop-off is the first 5 s; target ~70% retention overall)
- First line matches the title; first shot matches the thumbnail (subject + colours). Pay off the packaging within 30 s: most intro shots show the promised subject.
- **Plot promise**: state the storyline in the first 30 s and tease the end shot ("Jenga storytelling": the ending is known, the wobble is the fun).
- By ~20 s: context + stakes/payoff + curiosity gap, then start the body (first challenge/point) no later than 20 s.
- Match expectations, then **exceed** them: show the scale of effort in one glance (input bias).
- Open 1+ curiosity gaps (open loop, "N steps", partly hidden thing). Give just enough context.
- Must work **muted** (autoplay, TV): show, don't tell; text on screen.
- Visual change every ~1.5 s early on.
- Never open with self/channel/greeting. No subscribe/like ask in the first 60 s.
- Test: watch muted, in a noisy room, with a bored viewer. Cut where attention drifts.

## 4. Script & structure
- Story cycle = **setup -> tension -> payoff**, for the whole video and inside it. Cut anything that doesn't serve a beat ("every quarter second is sacred").
- Setup has two promises: **plot** (what happens) and **purpose / desire** (why it matters: a stake beyond the plot, e.g. "can she go home?", not "can it solve a maze?").
- Characterise the subject first (personality, quirks) so the desire lands; a twist that raises the stakes works well right after.
- Middle = 2-4 **inner story cycles** (phases), each with its own setup, rising tension and payoff.
- Tension: escalate difficulty step by step; **signpost** (return to an establishing/overview shot so viewers know where they are); confusion loses viewers.
- **Input bias**: show the effort (time, builds, CAD, prototypes, "56 pages of notes") so viewers value the result.
- Before each inner payoff, remind the outer payoff to re-hook.
- Final payoff gets its own mini cycle and full craft: wide/scale shots, music that fits the mood (e.g. bittersweet), and tie it to something bigger than the video.
- Make people care before context: mystery, problem, stake, decision.
- Low cognitive load: metaphors, humour, simple words. Fun, not homework.
- End "answered but open" and point to ONE specific next video (bingeability). CTA only after value, or none.
- Length: make it good, then long (TV viewers favour 12-20 min). Shorter videos can serve as high-CTR entry points.

## 5. Editing
- Keep the retention curve flat: (1) **visual variety**, a new shot every 3-5 s (second angle or zoom/scale change if one camera); (2) **contrast**, cut away to a side story or different footage so one long thread never goes stale; (3) **energy cycles**, high-energy intro of each segment then lower-energy exploring, 2-4 min each, shorter early, longer late; slow/emotional parts only in the last ~20%.
- Ending: reveal the big payoff, then end on a high note (dramatic, wholesome or funny), not a fade-out.
- Final cut pass: watch people (ideally fans, honest friends) watch it; where they get bored or reach for their phone, rework or cut.
- Pace matches the audience. Alternate peaks (fast cuts = energy) and valleys (holds = weight).
- One focal point per frame (position, contrast, blur, zoom, arrow). Keep it in a consistent place across cuts.
- Shot variety: extreme wide (scale), wide, medium, close-up, extreme close-up (detail). Camera emotion: tight = intimate, wide = isolation, slow push = tension, snap-in = urgency/humour.
- Cuts: straight, J/L-cuts, match cuts. Bridge awkward cuts with B-roll, text or motion. Trim silence gaps.
- Graphics only with purpose. Mostly position/scale/opacity keys. Consistent fonts, palette, grade.
- Music per section by feeling. Hit beats on key moments, crescendo into payoffs. SFX (whoosh/pop/ambience) sparingly. Speech always clear over music.
- Look different from the niche's default style.
- Quality floor: clean non-echoey audio, decent light.
- Final passes: (1) phone/speaker in a noisy room, (2) watch as a viewer and trim drag, (3) style feels like the channel.

## 6. Shorts
- Clear question/payoff in the first second, dynamic visuals, one channel premise. No mass AI/reposted content.
- Just end: no "thanks for watching", no subscribe ask, no dead air.
- View jail (stalls at ~1k / 10k / 30k): don't post more of the same; change topic or format.
  - ~1k: more dynamic visuals, one premise.
  - ~10k: reason to care up front, broader appeal (nostalgia, rarity).
  - ~30k: find the exact second retention leaks; fix the opening, cut the middle, tighten by single seconds.

## 7. After publishing
- Metrics: CTR (packaging/topic), AVD + retention graph (hook/pacing), average views per viewer (bingeability). Satisfaction is also surveyed, so don't clickbait beyond what you deliver.
- Fix the biggest leak first, then iterate on the next video. Do not just post more.

## Applying this in this repo
- Respect the project rules in CLAUDE.md. Timing, camera keys and captions of an existing video are fixed unless the user explicitly unlocks them. Without that, propose changes as notes or for a new video/cut.
- In 3D/Remotion terms: the "first shot" is the opening camera key and composition; "B-roll/cuts" are camera keys and highlight windows; "music/SFX" go through audio tracks (see the `add-sfx` skill).
- **Camera zoom and distance go in the Studio timeline, not in code.** Set tight, normal and wide framing (slow push, snap-in, wide reveal) with the Camera Distance track in `studio.json` `camera.keys` (`{ "frame": N, "distance": D }`, range 0.5 to 3, linear between keys). Do not edit the camera positions in `src/timeline.ts` just to zoom. Treat the user's hand-placed keys as theirs: change only the range you were asked to change, and never move their key frames. Put keys on scene boundaries and cue starts, hold the value inside a shot, and render a draft still on each new key to check for clipping. See the `camera-distance-timeline` skill for details.
- Narration lives in `public/captions/<lang>.srt`. Voice is recorded by the user unless they ask for generation, so never generate voice on your own.
- Output for a plan: topic + value prop, 3 title options, thumbnail concept, hook script (<=30 s, with the muted-visual plan), plot + purpose promises, story cycles (outer + inner, each setup/tension/payoff), final payoff plan, end/next-video hook.
