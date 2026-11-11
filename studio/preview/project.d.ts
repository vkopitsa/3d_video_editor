declare module '@project' {
  import type { ComponentType } from 'react';
  import type { StudioManifest, StudioInputProps } from '@studio/contract';
  export const manifest: StudioManifest;
  export const Video: ComponentType<StudioInputProps>;
}
