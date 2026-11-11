import React from 'react';
import { PlayerProvider } from './preview/usePlayer';
import { Preview } from './preview/Preview';
import { ManifestProvider, useManifest, useProjectName } from './manifest';
import { ChatPanel } from './chat/ChatPanel';
import { Timeline } from './timeline/Timeline';
import { Layers } from './layers/Layers';
import { RenderProvider, useRender } from './render/useRender';
import { usePlayer } from './preview/usePlayer';
import { MenuBar } from './menu/MenuBar';
import { ProjectProvider } from './projects/useProject';
import { addTag } from './tags/store';
import { makePartTag } from './tags/partTag';
import type { PickEvent } from '@studio/contract';

/** The menu bar inside an open project: render actions and the current frame come from the project's providers. */
const ProjectMenuBar: React.FC = () => {
  const m = useManifest();
  const name = useProjectName();
  const render = useRender();
  const { frame } = usePlayer();
  return <MenuBar title={m.title} projectPath={`projects/${name}`} render={render} frame={frame} durationInFrames={m.durationInFrames} />;
};

const Shell: React.FC = () => {
  const m = useManifest();
  return (
    <PlayerProvider>
      <RenderProvider>
      <div className="shell">
        <header className="top"><ProjectMenuBar /></header>
        <aside className="chat panel"><ChatPanel /></aside>
        <main className="center"><Preview quality="draft" editor onPick={(e: PickEvent) => addTag(makePartTag(m, e.partId, e.frame, e.instance))} /></main>
        <aside className="layers panel"><Layers /></aside>
        <footer className="timeline panel"><Timeline /></footer>
      </div>
      </RenderProvider>
    </PlayerProvider>
  );
};

export const App: React.FC = () => <ProjectProvider><ManifestProvider><Shell /></ManifestProvider></ProjectProvider>;
