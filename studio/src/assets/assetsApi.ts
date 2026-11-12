import { api } from '../session';
import type { AssetInfo } from './group';

const fail = async (r: Response): Promise<never> => {
  const j = await r.json().catch(() => ({}));
  throw new Error(typeof j.error === 'string' ? j.error : `Request failed (${r.status}).`);
};

const json = async (path: string, body: unknown): Promise<{ path?: string; warning?: string }> => {
  const r = await api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) await fail(r);
  return r.json();
};

export async function listAssets(): Promise<AssetInfo[]> {
  const r = await api('/api/assets');
  if (!r.ok) await fail(r);
  return r.json();
}

export async function uploadAsset(file: File): Promise<{ path: string; warning?: string }> {
  const r = await api(`/api/assets?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
  if (!r.ok) await fail(r);
  return r.json();
}

export const renameAsset = (path: string, newName: string) => json('/api/assets/rename', { path, newName });
export const deleteAsset = (path: string) => json('/api/assets/delete', { path });
export const assetUrl = (path: string) => `/api/assets/file?path=${encodeURIComponent(path)}`;
export const ASSET_DRAG_TYPE = 'application/x-studio-asset';

// Some browsers (WebKit) hide custom drag types until drop, so the dragged path is also kept here.
let dragging: string | null = null;
export function startAssetDrag(dt: DataTransfer, path: string) {
  dragging = path;
  dt.setData(ASSET_DRAG_TYPE, path);
  dt.effectAllowed = 'copy';
}
export const endAssetDrag = () => { dragging = null; };
export const isAssetDrag = (dt: DataTransfer) => dragging !== null || dt.types.includes(ASSET_DRAG_TYPE);
export const readAssetDrag = (dt: DataTransfer) => dt.getData(ASSET_DRAG_TYPE) || dragging || '';
