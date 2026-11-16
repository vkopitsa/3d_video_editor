import { contextLabel } from './agentContext';
import { query, type CanUseTool, type McpSdkServerConfigWithInstance, type HookCallback, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { toCacheUsage, toContextUsage, type ContextUsage } from '../shared/contextUsage';
import type { ContentBlock } from './attachments';
import type { SdkMcpConfig } from './mcp';

export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; summary: string }
  | { type: 'context'; usage: ContextUsage };

export type ToolVerdict = { allow: true } | { allow: false; message: string };

export type RunAgentOptions = {
  prompt: string | ContentBlock[];
  cwd: string;
  canUseTool: (tool: string, input: Record<string, unknown>) => Promise<ToolVerdict>;
  /** Policy check run for EVERY tool call via a PreToolUse hook (the CLI auto-allows some reads before canUseTool). */
  decide?: (tool: string, input: Record<string, unknown>) => 'allow' | 'deny' | 'ask';
  signal?: AbortSignal;
  /** Model id from the chat picker; empty/undefined falls back to STUDIO_MODEL, then the SDK default. */
  model?: string;
  /** Enabled MCP servers (Agent SDK `mcpServers` shape); permissions still go through `decide` / `canUseTool`. */
  mcpServers?: Record<string, SdkMcpConfig>;
  /** In-process SDK MCP servers (e.g. the Studio tools); they need streaming input, so the prompt is sent as a message. */
  sdkServers?: Record<string, McpSdkServerConfigWithInstance>;
  /** Appended to the Claude Code system prompt (rules, skills, project CLAUDE.md). */
  systemAppend?: string;
  /** SDK session id of an earlier turn of this chat: continues that conversation. */
  resume?: string;
};

export type RunAgent = (opts: RunAgentOptions, onEvent: (e: AgentEvent) => void) => Promise<{ ok: boolean; error?: string; sessionId?: string }>;

function summarize(input: Record<string, unknown>): string {
  if (typeof input.topic === 'string') return contextLabel(input);
  if (typeof input.frame === 'number') return `frame ${input.frame}`;
  if (typeof input.name === 'string') return input.name;
  const v = input.file_path ?? input.path ?? input.command ?? input.pattern ?? '';
  return typeof v === 'string' ? v : '';
}

async function* singleMessage(content: ContentBlock[]): AsyncGenerator<SDKUserMessage> {
  yield { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null };
}

/** Runs one agent turn on the user's own Claude Code login (no API key). */
export const runAgent: RunAgent = async ({ prompt, cwd, canUseTool, decide, signal, model, mcpServers, sdkServers, systemAppend, resume }, onEvent) => {
  const abortController = new AbortController();
  if (signal?.aborted) abortController.abort();
  signal?.addEventListener('abort', () => abortController.abort(), { once: true });
  const preToolUse: HookCallback = async (input) => {
    if (input.hook_event_name !== 'PreToolUse' || !decide) return {};
    const d = decide(input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>);
    if (d === 'allow') return {};
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: d,
        permissionDecisionReason: d === 'deny' ? `${input.tool_name} is not allowed (outside the project folder, or inside .git / .studio).` : 'Needs the user approval.',
      },
    };
  };
  const sdkCanUseTool: CanUseTool = async (tool, input) => {
    const v = await canUseTool(tool, input);
    return v.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: v.message };
  };
  let ok = false; // true only once a successful result arrives
  let error: string | undefined;
  let sessionId: string | undefined;
  const allServers = { ...mcpServers, ...sdkServers };
  const streaming = !!sdkServers && Object.keys(sdkServers).length > 0;
  try {
    const q = query({
      prompt: typeof prompt === 'string' && !streaming ? prompt : singleMessage(typeof prompt === 'string' ? [{ type: 'text', text: prompt }] : prompt),
      options: {
        cwd,
        permissionMode: 'default',
        canUseTool: sdkCanUseTool,
        settingSources: [], // decideTool is the only permission authority
        hooks: { PreToolUse: [{ hooks: [preToolUse] }] },
        ...(Object.keys(allServers).length ? { mcpServers: allServers } : {}),
        ...(systemAppend ? { systemPrompt: { type: 'preset' as const, preset: 'claude_code' as const, append: systemAppend } } : {}),
        ...(resume ? { resume } : {}),
        includePartialMessages: true,
        abortController,
        ...((model || process.env.STUDIO_MODEL) ? { model: model || process.env.STUDIO_MODEL } : {}),
      },
    });
    for await (const m of q as AsyncIterable<SDKMessage>) {
      if ('session_id' in m && typeof m.session_id === 'string' && m.session_id) sessionId = m.session_id;
      if (m.type === 'stream_event' && !m.parent_tool_use_id) {
        const ev = m.event as { type: string; delta?: { type: string; text?: string } };
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
          onEvent({ type: 'text', text: ev.delta.text });
        }
      } else if (m.type === 'assistant') {
        for (const b of m.message.content as Array<{ type: string; name?: string; input?: Record<string, unknown> }>) {
          if (b.type === 'tool_use') onEvent({ type: 'tool', name: b.name ?? '?', summary: summarize(b.input ?? {}) });
        }
      } else if (m.type === 'result' && !m.is_error) {
        ok = true;
        try { // real numbers from the SDK ('summary' = last response's usage, no extra token-count calls)
          const usage = toContextUsage(await q.getContextUsage({ detail: 'summary' }));
          const cache = toCacheUsage((m as { usage?: unknown }).usage);
          onEvent({ type: 'context', usage: cache ? { ...usage, cache } : usage });
        } catch { /* optional: the turn itself succeeded */ }
      } else if (m.type === 'result') {
        error = 'errors' in m && Array.isArray(m.errors) ? m.errors.join('; ') : String((m as { result?: string }).result ?? 'agent error');
      }
    }
  } catch (e) {
    ok = false;
    error = e instanceof Error ? e.message : String(e);
  }
  if (!ok && !error) error = abortController.signal.aborted ? 'Cancelled.' : 'The agent stopped without a result.';
  return { ok, error, sessionId };
};
