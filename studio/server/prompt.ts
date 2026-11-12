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
  'Keep part ids stable: never rename or remove a part id unless the request asks for it.',
  'Captions: public/captions/<lang>.srt (SRT; <lang> like uk, en), listed in studio.json captions.languages. Keep cue timing in sync with the video; a translation is a new file with the same timings, added to captions.languages.',
  'Edit only inside the project folder.',
  'Skills: when asked to create or edit a skill, write it to .studio/skills/<name>/SKILL.md (<name>: lowercase letters, digits, dashes; frontmatter with name and description, then the body). That is the only place the Skills panel reads. Never put skills in .claude/skills. Do not touch anything else under .studio/. Global skills (shared by all projects) live in the repo-root .studio/skills and are managed only from the Skills panel.',
];

export function buildPrompt(
  text: string,
  tags: Tag[],
  manifest: StudioManifest,
  sources: Record<string, Source>,
): string {
  const scene = (id: string) => manifest.scenes.find((s) => s.id === id);
  const one = (x: string) => x.replace(/\s+/g, ' ');
  const lines = tags.map((t) => {
    if (t.kind === 'part') {
      const src = sources[t.partId];
      const sc = scene(t.sceneId);
      return (
        `- Part "${one(t.label)}" (${t.partId})` +
        (t.instance !== undefined ? `, instance ${t.instance}` : '') +
        `, at ${mmss(t.time)} (frame ${t.frame})` +
        `, scene ${t.sceneId}` + (sc ? ` ${sc.start}–${sc.end}s` : '') +
        `, source ${src ? `${src.file}:${src.line}` : 'unknown'}`
      );
    }
    if (t.kind === 'scene') return `- Scene "${one(t.label)}" (${t.sceneId}), ${t.start}–${t.end}s`;
    if (t.kind === 'asset') return `- Asset: ${t.path} (use staticFile("${t.path.replace(/^public\//, '')}"))`;
    return `- Time range ${t.start}–${t.end}s (${mmss(t.start)}–${mmss(t.end)})`;
  });
  const parts = [text, ''];
  if (lines.length) parts.push('Context:', ...lines, '');
  return parts.join('\n').trimEnd();
}

/** Static guidance appended to the system prompt (once per session, not repeated in every user prompt). */
export function buildSystemAppend(skills: string, instructions: string): string {
  const parts = ['Rules:', ...RULES.map((r) => `- ${r}`)].join('\n');
  return [parts, skills, instructions && `# Project instructions (CLAUDE.md)\n${instructions}`].filter(Boolean).join('\n\n');
}
