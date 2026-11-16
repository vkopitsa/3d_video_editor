---
name: narration-fit
description: Keep caption/narration text short enough that each cue's generated voice ends before the next cue starts, so voice clips never overlap. Use whenever you write, rewrite, translate or extend captions (public/captions/<lang>.srt), part descriptions that become captions, or a script that will be voiced, and when the user reports voice clips talking over each other.
---

# Fit narration to the cue windows

Studio's voice generator (the Voice row on the timeline) makes one clip per caption cue and places it at the **cue start**. It does
not shorten, speed up or move clips. If a cue's text takes longer to speak than the time until the next cue starts,
the next clip starts while this one is still talking and the voices overlap.

So the cue text is the only lever. Size it before anyone generates voice.

## The budget

- **Window** = next cue start − this cue start (for the last cue: video end − cue start). Not the cue's own end time.
- **Speaking rate** ≈ 2.7 words/s for the TTS voices used here. Use a safe budget:

  `max words = floor((window_seconds − 0.5) × 2.6)`

  | window | max words |
  |---|---|
  | 2.5 s | 5 |
  | 3 s | 6 |
  | 4 s | 9 |
  | 5 s | 11 |
  | 6 s | 14 |
  | 8 s | 19 |
  | 10 s | 24 |

- Numbers, units and symbols are spoken as several words: "190 C (375 F)" ≈ 8 words, "CO2" ≈ 3. Spell or drop them.
  Avoid parenthetical asides entirely; TTS reads them aloud.
- Whole video: total words ≤ duration_seconds × 2.3 (a 5:00 video ≈ 700 words max, less with music-only gaps).

## How to write to the budget

- One idea per cue: the part's name plus one benefit or fact. Cut the "how it's built" half before the "why it matters" half.
- Do not move cue times, scenes or camera keys to make room (they sync to the picture). Shorten the text instead. Only
  re-time if the user explicitly asks to lengthen the video.
- Keep every language in sync: same meaning per cue in each `<lang>.srt`. A language that is only read (not voiced)
  may run a little longer, but keep it readable in the window (≈ 15 characters/s).
- Extra detail belongs in the description or a pinned comment, not in a 5 s cue.

## Check before handing over

Count words per cue against its window (a few lines of `node -e` over the SRT is enough) and fix every cue over budget.
After the voice is generated, check `audio-tracks.json`: on each `voice-<lang>` track, every clip must satisfy
`from + duration ≤ next.from`. Any overlap means that cue's text is still too long: shorten it and regenerate just that cue.

Tell the user that existing voice clips must be regenerated after a text change (timeline Voice row → **Regenerate all**,
or right-click a cue → **Generate voice**); never generate paid voice yourself unless asked.
