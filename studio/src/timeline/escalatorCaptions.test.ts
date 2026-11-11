import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSrt } from '@studio/contract';

describe('escalator captions', () => {
  const cues = parseSrt(readFileSync(new URL('../../../projects/escalator/public/captions/uk.srt', import.meta.url), 'utf8'));
  it('parses all 54 cues', () => expect(cues).toHaveLength(54));
  it('first cue is 0-5s', () => expect(cues[0]).toMatchObject({ start: 0, end: 5 }));
  it('last cue is 296.2-300s', () => expect(cues[53]).toMatchObject({ start: 296.2, end: 300 }));
});
