import type { AssetInfo } from '../../server/assets';

export type { AssetInfo };

/** Splits the asset list into the panel's three groups, each sorted by path. */
export function groupAssets(list: AssetInfo[]): { audio: AssetInfo[]; image: AssetInfo[]; other: AssetInfo[] } {
  const sorted = [...list].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    audio: sorted.filter((a) => a.kind === 'audio'),
    image: sorted.filter((a) => a.kind === 'image'),
    other: sorted.filter((a) => a.kind !== 'audio' && a.kind !== 'image'),
  };
}
