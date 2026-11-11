export type Tag =
  | { kind: 'part'; partId: string; label: string; instance?: number; frame: number; time: number; sceneId: string }
  | { kind: 'scene'; sceneId: string; label: string; start: number; end: number }
  | { kind: 'range'; start: number; end: number }
  | { kind: 'asset'; path: string };
