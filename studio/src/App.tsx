import React from 'react';
import { PlayerProvider } from './preview/usePlayer';
import { Preview } from './preview/Preview';
import { ManifestProvider, useManifest } from './manifest';
import { ChatPanel } from './chat/ChatPanel';
import { Timeline } from './timeline/Timeline';
import { Layers } from './layers/Layers';
import { RenderProvider } from './render/useRender';
import { addTag } from './tags/store';
import { makePartTag } from './tags/partTag';
import type { PickEvent } from '@studio/contract';

const Shell: React.FC = () => {
  const m = useManifest();
  return (
    <PlayerProvider>
      <RenderProvider>
      <div className="shell">
        <header className="top">{m.title}</header>
        <aside className="chat panel"><ChatPanel /></aside>
        <main className="center"><Preview quality="draft" editor onPick={(e: PickEvent) => addTag(makePartTag(m, e.partId, e.frame, e.instance))} /></main>
        <aside className="layers panel"><Layers /></aside>
        <footer className="timeline panel"><Timeline /></footer>
      </div>
      </RenderProvider>
    </PlayerProvider>
  );
};

export const App: React.FC = () => <ManifestProvider><Shell /></ManifestProvider>;
