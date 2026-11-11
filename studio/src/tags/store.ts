import { useCallback, useState } from 'react';
import type { Tag } from '../../shared/tags';

/** Minimal stub; S4 replaces the internals but keeps these names. */
export function useTags() {
  const [tags, setTags] = useState<Tag[]>([]);
  const addTag = useCallback((t: Tag) => setTags((cur) => [...cur, t]), []);
  const removeTag = useCallback((i: number) => setTags((cur) => cur.filter((_, k) => k !== i)), []);
  const clearTags = useCallback(() => setTags([]), []);
  return { tags, addTag, removeTag, clearTags };
}
