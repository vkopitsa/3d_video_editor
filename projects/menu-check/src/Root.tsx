import React from "react";
import { Composition } from "remotion";
import { Video } from "./Video";
import { manifest } from "./studio-entry";
export const RemotionRoot: React.FC = () => (
  <Composition id={manifest.compositionId} component={Video} durationInFrames={manifest.durationInFrames} fps={manifest.fps} width={manifest.width} height={manifest.height} />
);
