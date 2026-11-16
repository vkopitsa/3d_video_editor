import type { StudioManifest } from '@studio/contract';
import type { Tag } from '../shared/tags';

type Source = { file: string; line: number } | null;

function mmss(seconds: number): string {
  const s = Math.floor(seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const RULES = [
  'Keep frames deterministic: every frame must be a pure function of the frame number (no Date.now, no Math.random, no physics stepping).',
  "Do not move scene timings, camera keys or highlight windows unless the request asks for it.",
  'Story skeleton: each scene in studio.json may carry role (hook, setup, progress, payoff), purpose (one line: why the viewer cares, at most 200 characters) and energy (peak, valley). They are metadata, so setting them never moves timing. When you add or re-cut scenes, set them for every scene: hook first, a setup or progress before each payoff, a payoff last.',
  'Keep part ids stable: never rename or remove a part id unless the request asks for it.',
  'Captions: public/captions/<lang>.srt (SRT; <lang> like uk, en), listed in studio.json captions.languages. Keep cue timing in sync with the video; a translation is a new file with the same timings, added to captions.languages.',
  'Use mcp__studio__get_context (topics: overview, scenes, camera, captions, audio, parts, settings; filter with from/to/query) for project facts instead of reading large files.',
  'Edit only inside the project folder.',
  'Attached images (screenshots, photos) are the reference for the request: look at them, name the differences from the current scene, and match them. "Like the screenshot" or "realistic" means matching that reference, not a generic improvement.',
  'Skills: when asked to create or edit a skill, write it to .studio/skills/<name>/SKILL.md (<name>: lowercase letters, digits, dashes; frontmatter with name and description, then the body). That is the only place the Skills panel reads. Never put skills in .claude/skills. Do not touch anything else under .studio/. Global skills (shared by all projects) live in the repo-root .studio/skills and are managed only from the Skills panel.',
];

const VIEW_FRAME_RULE = 'Tool view_frame renders one frame and shows it to you (needs approval, costs GPU time and image tokens): use it sparingly, only to check a visual change.';

export function buildPrompt(
  text: string,
  tags: Tag[],
  manifest: StudioManifest,
  sources: Record<string, Source>,
): string {
  const scene = (id: string) => manifest.scenes.find((s) => s.id === id);
  const one = (x: string) => x.replace(/\s+/g, ' ');
  // Story skeleton of a tagged scene (role, energy, purpose), read from the current manifest, so the agent edits to the scene's role.
  const story = (sc: StudioManifest['scenes'][number] | undefined) => {
    if (!sc?.role) return '';
    return `, story role ${[sc.role, sc.energy].filter(Boolean).join(' ')}` + (sc.purpose ? ` (why: ${one(sc.purpose)})` : '');
  };
  const lines = tags.map((t) => {
    if (t.kind === 'part') {
      const src = sources[t.partId];
      const sc = scene(t.sceneId);
      return (
        `- Part "${one(t.label)}" (${t.partId})` +
        (t.instance !== undefined ? `, instance ${t.instance}` : '') +
        `, at ${mmss(t.time)} (frame ${t.frame})` +
        `, scene ${t.sceneId}` + (sc ? ` ${sc.start}–${sc.end}s` : '') + story(sc) +
        `, source ${src ? `${src.file}:${src.line}` : 'unknown'}`
      );
    }
    if (t.kind === 'scene') return `- Scene "${one(t.label)}" (${t.sceneId}), ${t.start}–${t.end}s` + story(scene(t.sceneId));
    if (t.kind === 'asset') return `- Asset: ${t.path} (use staticFile("${t.path.replace(/^public\//, '')}"))`;
    return `- Time range ${t.start}–${t.end}s (${mmss(t.start)}–${mmss(t.end)})`;
  });
  const parts = [text, ''];
  if (lines.length) parts.push('Context:', ...lines, '');
  return parts.join('\n').trimEnd();
}

/** Static guidance appended to the system prompt (once per session, not repeated in every user prompt). */
export function buildSystemAppend(skills: string, instructions: string, viewFrame = false): string {
  const rules = viewFrame ? [...RULES, VIEW_FRAME_RULE] : RULES;
  const parts = ['Rules:', ...rules.map((r) => `- ${r}`)].join('\n');
  return [parts, skills, instructions && `# Project instructions (CLAUDE.md)\n${instructions}`].filter(Boolean).join('\n\n');
}
