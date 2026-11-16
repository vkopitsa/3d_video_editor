import { getSettings, setSettings, useSettings, type Settings } from './settings/store';

/** Shared time display format for the player clock and timeline ruler; toggled by clicking the clock. */
export type TimeFormat = Settings['timeFormat'];
export const toggleTimeFormat = () => setSettings({ timeFormat: getSettings().timeFormat === 'mmss' ? 'sec' : 'mmss' });
export const useTimeFormat = () => useSettings().timeFormat;
export const fmtTime = (s: number, f: TimeFormat) => {
  const t = Math.floor(s);
  return f === 'sec' ? `${t}s` : `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
