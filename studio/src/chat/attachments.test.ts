import { describe, expect, it } from 'vitest';
import { checkPending } from './attachments';

const MB = 1024 * 1024;
const f = (name: string, size: number, type = '') => ({ name, size, type });

describe('checkPending', () => {
  it('accepts up to 10 files and reports the rest', () => {
    const list = Array.from({ length: 11 }, (_, i) => f(`n${i}.txt`, 10, 'text/plain'));
    const r = checkPending(list);
    expect(r.accepted).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(r.errors).toEqual(['Only 10 files can be attached to one message']);
  });
  it('refuses unsupported types by extension', () => {
    const r = checkPending([f('a.zip', 100, 'application/zip')]);
    expect(r.accepted).toEqual([]);
    expect(r.errors).toEqual(["Claude can't read .zip files"]);
  });
  it('accepts a 12 MB png (it is downscaled before upload)', () => {
    const r = checkPending([f('big.png', 12 * MB, 'image/png')]);
    expect(r).toEqual({ accepted: [0], errors: [] });
  });
  it('refuses a 25 MB pdf and a 400 KB text file', () => {
    const r = checkPending([f('a.pdf', 25 * MB, 'application/pdf'), f('b.txt', 400 * 1024, 'text/plain')]);
    expect(r.accepted).toEqual([]);
    expect(r.errors).toEqual(['a.pdf is too large (max 20 MB)', 'b.txt is too large (max 300 KB)']);
  });
  it('refuses files that push the total over 30 MB, counting images at 5 MB at most', () => {
    const r = checkPending([f('a.pdf', 18 * MB, 'application/pdf'), f('b.pdf', 18 * MB, 'application/pdf'), f('c.png', 40 * MB, 'image/png')]);
    expect(r.accepted).toEqual([0, 2]);
    expect(r.errors).toEqual(['b.pdf would take the message over 30 MB']);
  });
  it('accepts text by extension when the browser gives no type', () => {
    expect(checkPending([f('notes.md', 5), f('x.ts', 5)]).accepted).toEqual([0, 1]);
  });
});
