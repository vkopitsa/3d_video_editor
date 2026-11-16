import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { AttachmentStore, attachmentUpload, classifyAttachment, imageNote, toContentBlocks } from './attachments';

const png = (extra = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(extra)]);
const pdf = Buffer.from('%PDF-1.7\n...');

describe('classifyAttachment', () => {
  it('detects png and pdf by magic bytes regardless of name', () => {
    expect(classifyAttachment('a.dat', png())).toEqual({ ok: true, kind: 'image', mediaType: 'image/png' });
    expect(classifyAttachment('a.pdf', pdf)).toEqual({ ok: true, kind: 'pdf', mediaType: 'application/pdf' });
  });
  it('accepts utf-8 text and refuses invalid utf-8 binary', () => {
    expect(classifyAttachment('n.md', Buffer.from('héllo'))).toEqual({ ok: true, kind: 'text', mediaType: 'text/plain' });
    const r = classifyAttachment('x.bin', Buffer.from([0xff, 0xfe, 0x00, 0xc3, 0x28]));
    expect(r).toEqual({ ok: false, error: "Claude can't read .bin files" });
  });
  it('refuses oversize images and text', () => {
    const img = classifyAttachment('big.png', png(5 * 1024 * 1024));
    expect(img).toEqual({ ok: false, error: 'big.png is too large (max 5 MB)' });
    const t = classifyAttachment('big.txt', Buffer.alloc(300 * 1024 + 1, 'a'));
    expect(t.ok).toBe(false);
  });
});

describe('AttachmentStore', () => {
  it('puts, takes and removes entries', () => {
    const s = new AttachmentStore();
    const r = s.put('a.png', png());
    if (!r.ok) throw new Error('put failed');
    const got = s.take([r.id]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ id: r.id, name: 'a.png', kind: 'image' });
    expect(() => s.take([r.id])).toThrow();
  });
  it('rejects put of unreadable files', () => {
    expect(new AttachmentStore().put('x.bin', Buffer.from([0xff, 0xfe, 0xc3, 0x28])).ok).toBe(false);
  });
  it('throws on unknown id and on more than 10 files', () => {
    const s = new AttachmentStore();
    expect(() => s.take(['nope'])).toThrow();
    const ids = Array.from({ length: 11 }, (_, i) => {
      const r = s.put(`f${i}.txt`, Buffer.from('x'));
      if (!r.ok) throw new Error('put');
      return r.id;
    });
    expect(() => s.take(ids)).toThrow(/10/);
  });
  it('throws over 30 MB total, without consuming', () => {
    const s = new AttachmentStore();
    const ids = [0, 1, 2].map((i) => {
      const r = s.put(`d${i}.pdf`, Buffer.concat([pdf, Buffer.alloc(11 * 1024 * 1024)]));
      if (!r.ok) throw new Error('put');
      return r.id;
    });
    expect(() => s.take(ids)).toThrow(/30 MB/);
    expect(s.take([ids[0]])).toHaveLength(1);
  });
  it('expires entries after 30 minutes', () => {
    let now = 1000;
    const s = new AttachmentStore(() => now);
    const r = s.put('a.txt', Buffer.from('x'));
    if (!r.ok) throw new Error('put');
    now += 30 * 60 * 1000 + 1;
    expect(() => s.take([r.id])).toThrow();
  });
});

describe('toContentBlocks', () => {
  it('strips quotes and angle brackets from text file names', () => {
    const [, b] = toContentBlocks('hi', [{ id: '1', name: 'a"><x.txt', kind: 'text', mediaType: 'text/plain', data: Buffer.from('body') }]);
    expect(b).toEqual({ type: 'text', text: '<file name="ax.txt">\nbody\n</file>' });
  });
  it('orders text, image note, image, document, then text files', () => {
    const blocks = toContentBlocks('hi', [
      { id: '1', name: 'n.txt', kind: 'text', mediaType: 'text/plain', data: Buffer.from('body') },
      { id: '2', name: 'p.pdf', kind: 'pdf', mediaType: 'application/pdf', data: Buffer.from('P') },
      { id: '3', name: 'i.png', kind: 'image', mediaType: 'image/png', data: Buffer.from('I') },
    ]);
    expect(blocks).toEqual([
      { type: 'text', text: 'hi' },
      { type: 'text', text: imageNote(['i.png']) },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('I').toString('base64') } },
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: Buffer.from('P').toString('base64') } },
      { type: 'text', text: '<file name="n.txt">\nbody\n</file>' },
    ]);
  });
  it('adds no image note without images', () => {
    expect(toContentBlocks('hi', [{ id: '1', name: 'n.txt', kind: 'text', mediaType: 'text/plain', data: Buffer.from('b') }])[1])
      .toEqual({ type: 'text', text: '<file name="n.txt">\nb\n</file>' });
  });
  it('image note names the images and says they are inline', () => {
    const n = imageNote(['shot "1".png', 'b.jpg']);
    expect(n).toContain('2 image(s)');
    expect(n).toContain('"shot 1.png", "b.jpg"');
    expect(n).toContain('not files on disk');
  });
});

describe('attachmentUpload route', () => {
  const withServer = async (fn: (url: string, store: AttachmentStore) => Promise<void>) => {
    const store = new AttachmentStore();
    const app = express();
    app.post('/api/attachments', ...attachmentUpload(store));
    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    try { await fn(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/attachments`, store); }
    finally { srv.close(); }
  };
  const rawPost = (url: string, body: Buffer) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = http.request(url, { method: 'POST' }, (res) => {
        let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(d) }));
      });
      req.on('error', reject);
      req.removeHeader('content-type');
      req.end(body);
    });

  it('receives bytes when no Content-Type is sent', async () => {
    await withServer(async (url, store) => {
      const r = await rawPost(`${url}?name=notes.md`, Buffer.from('# hello'));
      expect(r.status).toBe(200);
      expect(store.take([r.json.id])[0].data.toString()).toBe('# hello');
    });
  });
  it('refuses an empty body', async () => {
    await withServer(async (url) => {
      const r = await rawPost(`${url}?name=notes.md`, Buffer.alloc(0));
      expect(r.status).toBe(400);
      expect(r.json.error).toBe('notes.md is empty');
    });
  });
});
