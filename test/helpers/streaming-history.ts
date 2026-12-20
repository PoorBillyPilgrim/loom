import type { StreamingHistoryFile } from "@/core/streaming-history";
import basicHistory from "../fixtures/streaming-history/StreamingHistory_music_0.json?raw";
import audio2014 from "../fixtures/streaming-history/Streaming_History_Audio_2014-2016.json?raw";
import audio2023 from "../fixtures/streaming-history/Streaming_History_Audio_2023.json?raw";
import video2023 from "../fixtures/streaming-history/Streaming_History_Video_2023.json?raw";

export const AUDIO_2023: StreamingHistoryFile = {
  name: "Streaming_History_Audio_2023.json",
  text: audio2023,
};
export const AUDIO_2014: StreamingHistoryFile = {
  name: "Streaming_History_Audio_2014-2016.json",
  text: audio2014,
};
export const VIDEO_2023: StreamingHistoryFile = {
  name: "Streaming_History_Video_2023.json",
  text: video2023,
};
export const BASIC_HISTORY: StreamingHistoryFile = {
  name: "StreamingHistory_music_0.json",
  text: basicHistory,
};
