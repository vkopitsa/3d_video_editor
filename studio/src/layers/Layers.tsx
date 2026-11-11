import React, { useMemo } from 'react';
import { useManifest } from '../manifest';
import { usePlayer } from '../preview/usePlayer';
import { addTag, useTags } from '../tags/store';
import { makePartTag } from '../tags/partTag';

export const Layers: React.FC = () => {
  const m = useManifest();
  const p = usePlayer();
  const { tags } = useTags();
  const groups = useMemo(() => {
    const g = new Map<string, typeof m.parts>();
    for (const part of m.parts) g.set(part.group, [...(g.get(part.group) ?? []), part]);
    return [...g.entries()];
  }, [m]);
  const picked = new Set(tags.flatMap((t) => (t.kind === 'part' ? [t.partId] : [])));
  return (
    <div className="layers-tree">
      <h3>Layers</h3>
      {groups.map(([group, parts]) => (
        <details key={group} open>
          <summary>{group}</summary>
          {parts.map((part) => (
            <button
              key={part.id}
              className={`layer${picked.has(part.id) ? ' picked' : ''}`}
              onClick={() => addTag(makePartTag(m, part.id, p.frame))}
              title={part.id}
            >
              {part.label}
            </button>
          ))}
        </details>
      ))}
    </div>
  );
};
