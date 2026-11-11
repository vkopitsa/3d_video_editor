import React from "react";
import { Composition } from "remotion";
import { Video } from "./Video";
import { DURATION, FPS } from "./timeline";
export const RemotionRoot: React.FC = () => (
  <Composition id="Escalator" component={Video} durationInFrames={DURATION} fps={FPS} width={1920} height={1080} />
);
