import React from "react";
import { Composition } from "remotion";
import { Video } from "./Video";
import { DURATION, FPS } from "./timeline";
import { manifest } from "./studio-entry";
export const RemotionRoot: React.FC = () => (
  <Composition id={manifest.compositionId} component={Video} durationInFrames={DURATION} fps={FPS} width={manifest.width} height={manifest.height} />
);
