import { describe, expect, it } from 'vitest';
import { cueAt, formatTime, isLangCode, parseSrt, parseTime, parseVtt, toSrt, toVtt } from './captions';

describe('captions', () => {
  it('parses SRT with CRLF and multi-line text', () => {
    expect(parseSrt('1\r\n00:00:01,500 --> 00:00:02,000\r\nA\r\nB\r\n')).toEqual([{ start: 1.5, end: 2, text: 'A B' }]);
  });
  it('round-trips SRT and VTT', () => {
    const cues = [{ start: 0, end: 5, text: 'Hi' }, { start: 3661.25, end: 3662, text: 'Later' }];
    expect(parseSrt(toSrt(cues))).toEqual(cues);
    expect(parseVtt(toVtt(cues))).toEqual(cues);
    expect(toVtt(cues).startsWith('WEBVTT\n\n00:00:00.000 --> 00:00:05.000')).toBe(true);
  });
  it('parses VTT with header, notes, ids and short timestamps', () => {
    const v = 'WEBVTT - x\n\nNOTE hi\n\nintro\n00:01.000 --> 00:02.500 align:start\nHello\n';
    expect(parseVtt(v)).toEqual([{ start: 1, end: 2.5, text: 'Hello' }]);
  });
  it('cueAt', () => {
    const cues = [{ start: 1, end: 2, text: 'a' }];
    expect(cueAt(cues, 1)?.text).toBe('a');
    expect(cueAt(cues, 2)).toBeNull();
    expect(cueAt(cues, 0.5)).toBeNull();
  });
  it('isLangCode', () => {
    for (const ok of ['uk', 'en', 'pt-BR', 'zh-Hans']) expect(isLangCode(ok)).toBe(true);
    for (const bad of ['', 'U', '../x', 'en/x', 'EN', 'a b', 5]) expect(isLangCode(bad)).toBe(false);
  });
  it('time helpers', () => {
    expect(formatTime(3661.5)).toBe('01:01:01,500');
    expect(parseTime('01:01:01,500')).toBe(3661.5);
    expect(parseTime('2.5')).toBe(2.5);
    expect(parseTime('abc')).toBeNull();
  });
});
