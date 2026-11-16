import React, { useCallback, useEffect, useState } from 'react';
import { ChatPanel } from '../chat/ChatPanel';
import { AssetsPanel } from '../assets/AssetsPanel';
import { StoryPanel } from '../story/StoryPanel';

export type LeftTab = 'chat' | 'assets' | 'story';
const TABS: { id: LeftTab; label: string }[] = [{ id: 'chat', label: 'Chat' }, { id: 'assets', label: 'Assets' }, { id: 'story', label: 'Story' }];
const KEY = 'studio.leftTab';
/** Raised to switch tabs from elsewhere (File → Add asset, "Ask Claude to use it"). */
export const SHOW_LEFT_TAB = 'studio:left-tab';
export const showLeftTab = (tab: LeftTab) => window.dispatchEvent(new CustomEvent(SHOW_LEFT_TAB, { detail: tab }));

const load = (): LeftTab => {
  try { const v = localStorage.getItem(KEY); return TABS.some((t) => t.id === v) ? (v as LeftTab) : 'chat'; } catch { return 'chat'; }
};

/** Chat | Assets | Story. All stay mounted (hidden) so the chat keeps its state and the panel keeps hearing File → Add asset. */
export const LeftTabs: React.FC = () => {
  const [tab, setTabState] = useState<LeftTab>(load);
  const setTab = useCallback((t: LeftTab) => {
    setTabState(t);
    try { localStorage.setItem(KEY, t); } catch { /* not persisted */ }
  }, []);
  useEffect(() => {
    const on = (e: Event) => setTab((e as CustomEvent<LeftTab>).detail);
    window.addEventListener(SHOW_LEFT_TAB, on);
    return () => window.removeEventListener(SHOW_LEFT_TAB, on);
  }, [setTab]);
  return (
    <div className="left-tabs">
      <div className="tabs" role="tablist">
        {TABS.map(({ id: t, label }) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`tab${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>
      <div className="tab-body" role="tabpanel" hidden={tab !== 'chat'}><ChatPanel /></div>
      <div className="tab-body" role="tabpanel" hidden={tab !== 'assets'}><AssetsPanel /></div>
      <div className="tab-body" role="tabpanel" hidden={tab !== 'story'}><StoryPanel /></div>
    </div>
  );
};
