import { lstat, readFile, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { CONTEXT_TOPICS, getContext } from './agentContext';
import { loadEnabledSkill } from './skills';

export const STUDIO_SERVER = 'studio';
export const VIEW_FRAME_TOOL = `mcp__${STUDIO_SERVER}__view_frame`;
export const GET_CONTEXT_TOOL = `mcp__${STUDIO_SERVER}__get_context`;
export const LOAD_SKILL_TOOL = `mcp__${STUDIO_SERVER}__load_skill`;

export type ViewFrame = (frame: number, quality: 'draft' | 'final', scale: number) => Promise<{ ok: true; file: string } | { ok: false; error: string }>;

export type StudioToolDeps = {
  /** view_frame is offered only when this is set. */
  viewFrame?: ViewFrame;
  projectDir: string;
  /** Repo root holding the global skills; project skills only when unset. */
  repoDir?: string;
};

const MAX_BYTES = 4 * 1024 * 1024;

/** Composition size from studio.json (read as a file, never imported); 1920x1080 when missing. */
export async function compositionSize(projectDir: string): Promise<{ width: number; height: number; frames?: number }> {
  try {
    const j = JSON.parse(await readFile(path.join(projectDir, 'studio.json'), 'utf8'));
    const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
    return {
      width: ok(j.width) ? j.width : 1920,
      height: ok(j.height) ? j.height : 1080,
      ...(Number.isInteger(j.durationInFrames) && j.durationInFrames > 0 ? { frames: j.durationInFrames } : {}),
    };
  } catch {
    return { width: 1920, height: 1080 };
  }
}

/** Remotion `scale` for the wanted output width, clamped to [0.1, 1]. */
export function viewScale(width: number, compositionWidth: number): number {
  const s = width / compositionWidth;
  return Math.round(Math.min(1, Math.max(0.1, s)) * 1000) / 1000;
}

/** Reads a still the render produced: must be a regular file (no symlink) directly inside <projectDir>/out. */
export async function readViewFile(projectDir: string, rel: string): Promise<{ ok: true; data: Buffer } | { ok: false; error: string }> {
  const outDir = path.resolve(projectDir, 'out');
  const file = path.resolve(projectDir, rel);
  if (path.dirname(file) !== outDir || !/^studio-view-\d+\.jpg$/.test(path.basename(file))) return { ok: false, error: 'Unexpected still path.' };
  try {
    const st = await lstat(file);
    if (!st.isFile()) return { ok: false, error: 'The still is not a regular file.' };
    if (st.size > MAX_BYTES) return { ok: false, error: 'The still is too large.' };
    if (path.dirname(await realpath(file)) !== (await realpath(outDir))) return { ok: false, error: 'Unexpected still path.' };
    return { ok: true, data: await readFile(file) };
  } catch (e) {
    return { ok: false, error: `Could not read the still: ${(e as Error).message}` };
  }
}

const text = (t: string, isError = false) => ({ content: [{ type: 'text' as const, text: t }], ...(isError ? { isError: true } : {}) });

export function studioToolServer(deps: StudioToolDeps): McpSdkServerConfigWithInstance {
  const { viewFrame } = deps;
  return createSdkMcpServer({
    name: STUDIO_SERVER,
    version: '1.0.0',
    tools: [
      tool(
        'get_context',
        'Get compact project facts (scenes, camera, captions, audio, parts, settings) without reading large files.',
        {
          topic: z.enum(CONTEXT_TOPICS),
          from: z.number().int().min(0).optional(),
          to: z.number().int().min(0).optional(),
          lang: z.string().optional(),
          query: z.string().optional(),
        },
        async (args) => text(await getContext(deps.projectDir, args)),
      ),
      tool(
        'load_skill',
        'Load the instructions of one enabled Studio skill (listed in the system prompt) by name.',
        { name: z.string() },
        async ({ name }) => {
          const body = await loadEnabledSkill(deps.projectDir, deps.repoDir, name);
          return body === null ? text(`No enabled skill named "${name}".`, true) : text(body);
        },
      ),
      ...(viewFrame ? [tool(
        'view_frame',
        'Render one video frame and look at it. Use only when you need to visually check a change. Default 768px draft is enough; use larger width/final only for fine detail. Each call costs GPU time (~tens of s) and image tokens.',
        {
          frame: z.number().int().min(0),
          quality: z.enum(['draft', 'final']).default('draft'),
          width: z.number().int().min(256).max(1920).default(768),
        },
        async ({ frame, quality, width }) => {
          const size = await compositionSize(deps.projectDir);
          if (size.frames !== undefined && frame >= size.frames) return text(`frame must be 0-${size.frames - 1}`, true);
          const scale = viewScale(width, size.width);
          const r = await viewFrame(frame, quality, scale);
          if (!r.ok) return text(r.error, true);
          const img = await readViewFile(deps.projectDir, r.file);
          await rm(path.resolve(deps.projectDir, r.file), { force: true }).catch(() => {});
          if (!img.ok) return text(img.error, true);
          return {
            content: [
              { type: 'image' as const, data: img.data.toString('base64'), mimeType: 'image/jpeg' },
              { type: 'text' as const, text: `frame ${frame}, ${Math.round(size.width * scale)}x${Math.round(size.height * scale)}` },
            ],
          };
        },
      )] : []),
    ],
  });
}
