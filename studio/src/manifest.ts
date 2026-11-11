import { manifest } from '@project';
import type { StudioManifest } from '@studio/contract';

export const useManifest = (): StudioManifest => manifest;
