import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { addTag, clearTags, getTags, removeTag } from './store';
import { sceneAt } from '../timeline/sceneAt';
import { makePartTag } from './partTag';

const m = JSON.parse(readFileSync(new URL('../../../projects/escalator/studio.json', import.meta.url), 'utf8'));

describe('tag store', () => {
  beforeEach(clearTags);
  it('dedupes identical tags', () => {
    addTag({ kind: 'range', start: 1, end: 2 });
    addTag({ kind: 'range', start: 1, end: 2 });
    addTag({ kind: 'range', start: 1, end: 3 });
    expect(getTags()).toHaveLength(2);
  });
  it('removeTag and clearTags', () => {
    addTag({ kind: 'range', start: 1, end: 2 });
    addTag({ kind: 'range', start: 3, end: 4 });
    removeTag(0);
    expect(getTags()).toEqual([{ kind: 'range', start: 3, end: 4 }]);
    clearTags();
    expect(getTags()).toEqual([]);
  });
});

describe('sceneAt', () => {
  it('165s is tension, 153s is drive', () => { expect(sceneAt(165, m.scenes).id).toBe('tension'); expect(sceneAt(153, m.scenes).id).toBe('drive'); });
  it('300s is the last scene', () => expect(sceneAt(300, m.scenes)).toBe(m.scenes[m.scenes.length - 1]));
  it('part tag gets scene and label', () => {
    const p = m.parts[0];
    expect(makePartTag(m, p.id, 4590, 12)).toMatchObject({ kind: 'part', label: p.label, instance: 12, sceneId: 'drive', time: 153 });
  });
});
