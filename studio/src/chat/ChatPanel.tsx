import React, { useEffect, useRef, useState } from 'react';
import { useTags } from '../tags/store';
import { tagLabel, useChat, type ChatItem } from './useChat';
import { AUTH_MESSAGE } from '../session';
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
          {it.text}
        </div>
      );
    case 'assistant': return <div className="msg assistant">{it.text}</div>;
    case 'tool': return <div className="tool-line" title={it.summary}>{it.name} <span className="muted">{it.summary}</span></div>;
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

export const ChatPanel: React.FC = () => {
  const { items, busy, connected, authFailed, ask, approve, undo, cancel } = useChat();
  const { tags, removeTag, clearTags } = useTags();
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [items]);

  const submit = () => {
    const t = text.trim();
    if (!t || busy || !connected) return;
    ask(t, tags);
    setText('');
    clearTags();
  };

  return (
    <div className="chat-panel">
      <div className="chat-list">
        {authFailed && <div className="msg info error" role="alert">{AUTH_MESSAGE}</div>}
        {items.length === 0 && <p className="muted">Click parts in the preview to tag them, then describe the change.</p>}
        {items.map((it, i) => <Item key={i} it={it} busy={busy} approve={approve} undo={undo} />)}
        {busy && <div className="working"><span className="spinner" /> Claude is working… <button onClick={cancel}>Stop</button></div>}
        <div ref={endRef} />
      </div>
      <div className="chat-input">
        {tags.length > 0 && (
          <div className="chips">
            {tags.map((t, i) => <span key={i} className="chip">{tagLabel(t)}<button aria-label="Remove tag" onClick={() => removeTag(i)}>×</button></span>)}
          </div>
        )}
        <textarea
          value={text}
          placeholder={connected ? 'Describe the change…' : authFailed ? AUTH_MESSAGE : 'Connecting…'}
          disabled={!connected}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
        />
        <button className="on" disabled={busy || !connected || !text.trim()} onClick={submit}>{busy ? 'Working…' : 'Send'}</button>
      </div>
    </div>
  );
};
