import { describe, expect, it } from 'vitest';
import { applyEvent } from './useChat';

describe('applyEvent', () => {
  it('replays a recorded turn into items, merging text and marking resolved approvals', () => {
    const events = [
      { type: 'user', text: 'hi', tags: [], attachments: [{ name: 'a.png', kind: 'image' }] },
      { type: 'text', text: 'he' }, { type: 'text', text: 'y' },
      { type: 'tool', name: 'Read', summary: 'x' },
      { type: 'approval', id: '1', tool: 'Bash', summary: 'ls' },
      { type: 'resolved', id: '1', allow: true },
      { type: 'done', commit: 'abc1234', ok: true, seconds: 3, files: 1 },
    ];
    const items = applyEvent([{ kind: 'info', text: 'stale' }], { type: 'history', chatId: 'c', events });
    expect(items.map((i) => i.kind)).toEqual(['user', 'assistant', 'tool', 'approval', 'done']);
    expect(items[1]).toMatchObject({ text: 'hey' });
    expect(items[3]).toMatchObject({ answer: true });
  });
  it('does not duplicate an approval that state re-announces, and marks undone turns', () => {
    let items = applyEvent([], { type: 'approval', id: '1', tool: 'Bash', summary: 'ls' });
    items = applyEvent(items, { type: 'state', working: true, pendingApprovals: [{ id: '1', tool: 'Bash', summary: 'ls' }] });
    expect(items).toHaveLength(1);
    items = applyEvent(items, { type: 'done', commit: 'c1', ok: true, seconds: 1, files: 1 });
    items = applyEvent(items, { type: 'notice', message: 'back', reverted: ['x'], undone: 'c1' });
    expect(items[1]).toMatchObject({ undone: true });
  });
});
