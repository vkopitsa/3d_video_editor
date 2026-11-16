import React, { useEffect, useRef, useState } from 'react';
import { useTags } from '../tags/store';
import { ContextUsageView } from './ContextUsage';
import { tagLabel, useChat, type ChatItem } from './useChat';
import { AUTH_MESSAGE } from '../session';
import { checkPending, kindOf, type Pending } from './attachments';
import { AttachmentCards } from './AttachmentCards';
import { MODELS } from '../../shared/models';
import { SkillsPanel } from './SkillsPanel';
import { CHAT_PREFILL } from '../captions/CaptionsDialog';
import type { ApprovalDetail } from '../../server/approvalDetail';

/** The complete content of what will run or change, scrollable, never truncated. */
const Detail: React.FC<{ d: ApprovalDetail }> = ({ d }) => {
  const warn = d.sensitive && <div className="approval-warn">This changes a project script or package file. Read all of it.</div>;
  if (d.kind === 'bash') return <>{warn}<pre className="approval-full" aria-label="Command">{d.command}</pre></>;
  if (d.kind === 'write') return <>{warn}<div className="muted">Write {d.file} with this content:</div><pre className="approval-full" aria-label="New file content">{d.content}</pre></>;
  if (d.kind === 'edit') {
    return (
      <>
        {warn}
        <div className="muted">Edit {d.file}</div>
        {d.edits.map((e, i) => (
          <pre key={i} className="approval-full diff" aria-label="Change">
            {e.old.split('\n').map((l, j) => <div key={`o${j}`} className="del">{`- ${l}`}</div>)}
            {e.new.split('\n').map((l, j) => <div key={`n${j}`} className="add">{`+ ${l}`}</div>)}
          </pre>
        ))}
      </>
    );
  }
  return <>{warn}<pre className="approval-full">{d.json}</pre></>;
};

const Item: React.FC<{ it: ChatItem; busy: boolean; approve(id: string, a: boolean): void; undo(c: string): void }> = ({ it, busy, approve, undo }) => {
  switch (it.kind) {
    case 'user':
      return (
        <div className="msg user">
          {it.tags.length > 0 && <div className="chips">{it.tags.map((t, i) => <span key={i} className="chip">{tagLabel(t)}</span>)}</div>}
          {it.attachments && it.attachments.length > 0 && <AttachmentCards items={it.attachments} />}
          {it.text}
        </div>
      );
    case 'assistant': return <div className="msg assistant">{it.text}</div>;
    case 'tool':
      if (it.name === 'mcp__studio__load_skill') {
        return <div className="tool-line skill-line" title={`Skill ${it.summary} loaded`}>⏺ Skill({it.summary}) <span className="muted">⎿ loaded skill</span></div>;
      }
      return <div className="tool-line" title={it.summary}>{it.name} <span className="muted">{it.summary}</span></div>;
    case 'approval':
      return (
        <div className="approval">
          <div><b>{it.tool}</b> needs your approval</div>
          <code>{it.summary}</code>
          {it.detail && <Detail d={it.detail} />}
          {it.answer === undefined
            ? <div className="row"><button className="on" onClick={() => approve(it.id, true)}>Approve</button><button onClick={() => approve(it.id, false)}>Deny</button></div>
            : <div className="muted">{it.answer ? 'Approved' : 'Denied'}</div>}
        </div>
      );
    case 'info': return <div className={`msg info${it.error ? ' error' : ''}`}>{it.text}</div>;
    case 'done':
      return (
        <div className="turn-end">
          <span className="muted">{it.ok ? '' : 'Failed. '}Worked for {it.seconds}s, {it.files} file{it.files === 1 ? '' : 's'}</span>
          {it.commit && (
            <button disabled={busy || it.undone} title="Go back to before this change" onClick={() => undo(it.commit!)}>
              {it.undone ? 'Undone' : '↶ Undo'}
            </button>
          )}
        </div>
      );
  }
};

const MODEL_KEY = 'studio.model';
const loadModel = (): string => {
  try { const v = localStorage.getItem(MODEL_KEY) ?? ''; return MODELS.some((m) => m.id === v) ? v : ''; } catch { return ''; }
};

const APPROVE_KEY = 'studio.approveMode';
const APPROVE_MODES = [
  { id: 'ask', label: 'Ask every time' },
  { id: 'edits', label: 'Auto-approve edits' },
  { id: 'auto', label: 'Auto-approve all' },
];
const loadApprove = (): string => {
  try { const v = localStorage.getItem(APPROVE_KEY) ?? ''; return APPROVE_MODES.some((m) => m.id === v) ? v : 'ask'; } catch { return 'ask'; }
};

export const ChatPanel: React.FC = () => {
  const [model, setModel] = useState(loadModel);
  const pickModel = (v: string) => { setModel(v); try { localStorage.setItem(MODEL_KEY, v); } catch { /* ignore */ } };
  const [approveMode, setApproveMode] = useState(loadApprove);
  const pickApprove = (v: string) => { setApproveMode(v); try { localStorage.setItem(APPROVE_KEY, v); } catch { /* storage unavailable */ } };
  const { items, context, busy, connected, authFailed, chats, currentChat, ask, approve, undo, cancel, newChat, openChat, deleteChat } = useChat();
  const { tags, removeTag, clearTags } = useTags();
  const [text, setText] = useState('');
  useEffect(() => { // e.g. the Captions dialog's "Ask chat": fill the input, never send
    const on = (e: Event) => setText(String((e as CustomEvent).detail ?? ''));
    window.addEventListener(CHAT_PREFILL, on);
    return () => window.removeEventListener(CHAT_PREFILL, on);
  }, []);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [items]);

  const [pending, setPending] = useState<Pending[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const keyN = useRef(1);
  // Previews still pending at unmount are ours to free (sent ones belong to the chat bubble).
  useEffect(() => () => { for (const p of pendingRef.current) if (p.previewUrl) URL.revokeObjectURL(p.previewUrl); }, []);

  const addFiles = (files: File[]) => {
    if (!files.length) return;
    const cur = pendingRef.current;
    const { accepted, errors } = checkPending([...cur.map((p) => ({ name: p.name, size: p.size, type: p.blob.type })), ...files.map((f) => ({ name: f.name, size: f.size, type: f.type }))]);
    const add: Pending[] = accepted.filter((i) => i >= cur.length).map((i) => {
      const f = files[i - cur.length];
      const kind = kindOf(f)!;
      return { key: `a${keyN.current++}`, name: f.name, size: f.size, kind, blob: f, previewUrl: kind === 'image' ? URL.createObjectURL(f) : undefined };
    });
    setPending([...cur, ...add]);
    setProblems(errors);
  };
  const removePending = (i: number) => {
    const p = pending[i];
    if (p?.previewUrl) URL.revokeObjectURL(p.previewUrl);
    setPending(pending.filter((_, j) => j !== i));
    setProblems([]);
  };

  const submit = async () => {
    const t = text.trim();
    if (!t || busy || !connected) return;
    if (await ask(t, tags, pending, model, approveMode)) {
      setText('');
      clearTags();
      for (const p of pending) if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      setPending([]);
      setProblems([]);
    }
  };

  return (
    <div
      className={`chat-panel${dragging ? ' dragging' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setDragging(false); addFiles([...e.dataTransfer.files]); }}
    >
      <div className="chat-head row">
        <select aria-label="Chat" title="Chat history" value={currentChat ?? ''} disabled={busy || chats.length === 0} onChange={(e) => openChat(e.target.value)}>
          {chats.length === 0 && <option value="">New chat</option>}
          {chats.map((c) => <option key={c.id} value={c.id}>{c.title || 'New chat'}</option>)}
        </select>
        <button disabled={busy || !connected} title="Start a new chat" onClick={newChat}>+ New</button>
        <button disabled={busy || !currentChat} title="Delete this chat" aria-label="Delete chat" onClick={() => { if (currentChat && confirm('Delete this chat?')) deleteChat(currentChat); }}>🗑</button>
      </div>
      <div className="chat-list">
        {authFailed && <div className="msg info error" role="alert">{AUTH_MESSAGE}</div>}
        {items.length === 0 && <p className="muted">Click parts in the preview to tag them, then describe the change.</p>}
        {items.map((it, i) => <Item key={i} it={it} busy={busy} approve={approve} undo={undo} />)}
        {busy && <div className="working"><span className="spinner" /> Claude is working… <button onClick={cancel}>Stop</button></div>}
        <div ref={endRef} />
      </div>
      <div className="chat-input">
        <SkillsPanel />
        <ContextUsageView usage={context} />
        {tags.length > 0 && (
          <div className="chips">
            {tags.map((t, i) => <span key={i} className="chip">{tagLabel(t)}<button aria-label="Remove tag" onClick={() => removeTag(i)}>×</button></span>)}
          </div>
        )}
        {pending.length > 0 && <AttachmentCards items={pending} onRemove={removePending} />}
        <textarea
          aria-label="Message to Claude"
          value={text}
          placeholder={connected ? 'Describe the change…' : authFailed ? AUTH_MESSAGE : 'Connecting…'}
          disabled={!connected}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const imgs = [...e.clipboardData.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter((f): f is File => !!f);
            if (imgs.length) { e.preventDefault(); addFiles(imgs); }
          }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
        />
        {problems.length > 0 && <div className="att-errors" role="alert">{problems.map((p, i) => <div key={i}>{p}</div>)}</div>}
        <div className="row">
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <button disabled={!connected} title="Attach images, PDFs or text files" onClick={() => fileRef.current?.click()}>📎 Attach</button>
          <select aria-label="Model" title="Model for the next request" value={model} disabled={busy} onChange={(e) => pickModel(e.target.value)}>
            {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <select aria-label="Approvals" className={approveMode === 'auto' ? 'warn' : undefined} title="Which agent actions run without asking you" value={approveMode} onChange={(e) => pickApprove(e.target.value)}>
            {APPROVE_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <button className="on" disabled={busy || !connected || !text.trim()} onClick={submit}>{busy ? 'Working…' : 'Send'}</button>
        </div>
      </div>
    </div>
  );
};
