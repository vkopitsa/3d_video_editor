import React from "react";
import { Audio, Sequence, staticFile } from "remotion";
import { clipVolumeAt, type AudioTracksData } from "@studio/contract";

/** Studio's audio tracks (audio-tracks.json). Pure function of the frame; muted tracks render nothing. */
export const AudioTracks: React.FC<{ data: AudioTracksData }> = ({ data }) => (
  <>
    {data.tracks.filter((t) => !t.muted).flatMap((t) =>
      t.clips.map((c) => (
        <Sequence key={`${t.id}:${c.id}`} from={c.from} durationInFrames={c.duration} layout="none">
          <Audio src={staticFile(c.src)} startFrom={c.trimStart} volume={t.volumeKeys?.length
            // Remotion passes the frame relative to this Sequence; clipVolumeAt converts it to the absolute frame.
            ? (f: number) => clipVolumeAt(t, c, f)
            : t.volume * c.volume} />
        </Sequence>
      )),
    )}
  </>
);
