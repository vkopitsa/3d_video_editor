import { query, type CanUseTool, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';

export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; summary: string };

export type ToolVerdict = { allow: true } | { allow: false; message: string };

export type RunAgentOptions = {
  prompt: string;
  cwd: string;
  canUseTool: (tool: string, input: Record<string, unknown>) => Promise<ToolVerdict>;
  signal?: AbortSignal;
};

export type RunAgent = (opts: RunAgentOptions, onEvent: (e: AgentEvent) => void) => Promise<{ ok: boolean; error?: string }>;

function summarize(input: Record<string, unknown>): string {
  const v = input.file_path ?? input.path ?? input.command ?? input.pattern ?? '';
  return typeof v === 'string' ? v : '';
}

/** Runs one agent turn on the user's own Claude Code login (no API key). */
export const runAgent: RunAgent = async ({ prompt, cwd, canUseTool, signal }, onEvent) => {
  const abortController = new AbortController();
  signal?.addEventListener('abort', () => abortController.abort());
  const sdkCanUseTool: CanUseTool = async (tool, input) => {
    const v = await canUseTool(tool, input);
    return v.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: v.message };
  };
  let ok = true;
  let error: string | undefined;
  try {
    const q = query({
      prompt,
      options: {
        cwd,
        permissionMode: 'default',
        canUseTool: sdkCanUseTool,
        settingSources: [], // decideTool is the only permission authority
        includePartialMessages: true,
        abortController,
        ...(process.env.STUDIO_MODEL ? { model: process.env.STUDIO_MODEL } : {}),
      },
    });
    for await (const m of q as AsyncIterable<SDKMessage>) {
      if (m.type === 'stream_event' && !m.parent_tool_use_id) {
        const ev = m.event as { type: string; delta?: { type: string; text?: string } };
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
          onEvent({ type: 'text', text: ev.delta.text });
        }
      } else if (m.type === 'assistant') {
        for (const b of m.message.content as Array<{ type: string; name?: string; input?: Record<string, unknown> }>) {
          if (b.type === 'tool_use') onEvent({ type: 'tool', name: b.name ?? '?', summary: summarize(b.input ?? {}) });
        }
      } else if (m.type === 'result' && m.is_error) {
        ok = false;
        error = 'errors' in m && Array.isArray(m.errors) ? m.errors.join('; ') : String((m as { result?: string }).result ?? 'agent error');
      }
    }
  } catch (e) {
    ok = false;
    error = e instanceof Error ? e.message : String(e);
  }
  return { ok, error };
};
