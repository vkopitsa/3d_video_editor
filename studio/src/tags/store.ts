import { useSyncExternalStore } from 'react';
import type { Tag } from '../../shared/tags';

const key = (t: Tag) => JSON.stringify(t);

/** Module-level store so the chat, preview, timeline and layers share one tag list. */
let tags: Tag[] = [];
const listeners = new Set<() => void>();
const set = (next: Tag[]) => { tags = next; listeners.forEach((l) => l()); };

/** Adds a tag unless an identical one is already present. */
export const addTag = (t: Tag) => { if (!tags.some((x) => key(x) === key(t))) set([...tags, t]); };
export const removeTag = (i: number) => set(tags.filter((_, k) => k !== i));
export const clearTags = () => set([]);
export const getTags = () => tags;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useTags() {
  const cur = useSyncExternalStore(subscribe, getTags, getTags);
  return { tags: cur, addTag, removeTag, clearTags };
}
