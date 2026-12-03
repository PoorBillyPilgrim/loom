// Where `npm run dev` keeps the local D1, so `npm run ask` reads the same Listeners.
// The Vite plugin adds "v3" itself, but getPlatformProxy needs the full path
export const LOCAL_STATE_DIR = ".wrangler/state";
export const LOCAL_STATE_PATH = `${LOCAL_STATE_DIR}/v3`;
