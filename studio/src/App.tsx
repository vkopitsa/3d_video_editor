import React from 'react';
import { PlayerProvider } from './preview/usePlayer';
import { Preview } from './preview/Preview';
import { useManifest } from './manifest';

export const App: React.FC = () => {
  const m = useManifest();
  return (
    <PlayerProvider>
      <div className="shell">
        <header className="top">{m.title}</header>
        <aside className="chat panel"><h3>Chat</h3><p className="muted">Coming in S3.</p></aside>
        <main className="center"><Preview quality="draft" editor onPick={(e) => console.log('pick', e)} /></main>
        <aside className="layers panel"><h3>Layers</h3><p className="muted">Coming in S4.</p></aside>
        <footer className="timeline panel"><h3>Timeline</h3><p className="muted">Coming in S4.</p></footer>
      </div>
    </PlayerProvider>
  );
};
