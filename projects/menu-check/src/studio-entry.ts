import type { StudioManifest } from "@studio/contract";
import studio from "../studio.json";

export { Video } from "./Video";
export { scenes } from "./scenes";
export const manifest: StudioManifest = studio as StudioManifest;
