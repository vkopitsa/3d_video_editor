import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSrt } from './srt';

describe('parseSrt', () => {
  const cues = parseSrt(readFileSync(new URL('../../../projects/escalator/escalator_uk.srt', import.meta.url), 'utf8'));
  it('parses all 54 cues', () => expect(cues).toHaveLength(54));
  it('first cue is 0-5s', () => expect(cues[0]).toMatchObject({ index: 1, start: 0, end: 5 }));
  it('last cue is 296.2-300s', () => expect(cues[53]).toMatchObject({ index: 54, start: 296.2, end: 300 }));
  it('handles CRLF and multi-line text', () => {
    const c = parseSrt('1\r\n00:00:01,500 --> 00:00:02,000\r\nA\r\nB\r\n');
    expect(c).toEqual([{ index: 1, start: 1.5, end: 2, text: 'A B' }]);
  });
});
