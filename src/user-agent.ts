import { version } from "../package.json";

// ListenBrainz and MusicBrainz may block requests that don't say how to contact the app's maintainer
export const USER_AGENT = `Loom/${version} ( https://github.com/PoorBillyPilgrim/loom )`;
