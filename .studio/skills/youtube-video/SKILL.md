---
name: youtube-video
description: Plan, script, edit and review a YouTube video (long-form or Short) for maximum clicks, retention and recommendation. Use when asked to make a video "better for YouTube", plan a new video/topic, write a title/thumbnail/hook/script, tune pacing or editing, or diagnose low views / Shorts "view jail".
---

# Make the best YouTube video

Work in this order. Don't skip ahead: a weak topic can't be saved by editing.

## 1. Topic (earns impressions)
- Small channels win on topic, not fame. Ask: "do my viewers want this *now*?"
- Find proof: outperforming videos from ~10 channels of similar size (<5-10k subs), not giants. Combine two proven angles into one idea.
- Pick topics big channels don't serve. Stay inside one clear audience/niche; narrow is fine. No off-niche trend-hopping.
- Mix evergreen with timely topics.
- Value proposition = entertain, teach or inform. Name it in one sentence.

## 2. Packaging first (before script)
- Write title + thumbnail concept before anything else. Proceed only at ~90% confidence it gets clicks.
- Borrow proven formulas (e.g. "value concentration": "I tested 500 X"). Show effort/scale ("3 years", "7 days").
- Thumbnail: one focal subject, few words, readable at phone size.

## 3. Hook (first 5-30 s; biggest drop-off is the first 5 s)
- First line matches the title; first shot matches the thumbnail (subject + colours).
- Open 1+ curiosity gaps (open loop, "N steps", partly hidden thing). Give just enough context.
- Must work **muted** (autoplay, TV): show, don't tell; text on screen.
- Visual change every ~1.5 s early on.
- Never open with self/channel/greeting. No subscribe/like ask in the first 60 s.
- Test: watch muted, in a noisy room, with a bored viewer. Cut where attention drifts.

## 4. Script & structure
- Skeleton of ~8 beats: setup → progress → payoff. Cut anything that doesn't serve a beat.
- Make people care before context: mystery, problem, stake, decision.
- Low cognitive load: metaphors, humour, simple words. Fun, not homework.
- End "answered but open" and point to ONE specific next video (bingeability). CTA only after value, or none.
- Length: make it good, then long (TV viewers favour 12-20 min). Shorter videos can serve as high-CTR entry points.

## 5. Editing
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
- Respect the project rules in CLAUDE.md: timing, camera keys and captions of an existing video are fixed. Propose changes as notes or for a new video/cut, unless the user explicitly unlocks timing.
- In 3D/Remotion terms: the "first shot" is the opening camera key and composition; "B-roll/cuts" are camera keys and highlight windows; "music/SFX" go through audio tracks (see the `add-sfx` skill).
- Output for a plan: topic + value prop, 3 title options, thumbnail concept, hook script (≤30 s, with the muted-visual plan), 8-beat skeleton, end/next-video hook.
