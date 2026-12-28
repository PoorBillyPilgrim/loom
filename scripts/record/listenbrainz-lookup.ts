import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { format, resolveConfig } from "prettier";
import { getPlatformProxy } from "wrangler";
import { listenBrainzCredentials } from "@/core/connections";
import { MESSAGES } from "@/core/messages";
import { getDb } from "@/db/client";
import { LISTENBRAINZ_API_URL } from "@/listenbrainz/client";
import { USER_AGENT } from "@/user-agent";
import { LOCAL_STATE_PATH } from "../../local-state";
import { findOwner, Stop } from "../local-owner";

const FIXTURES_DIR = path.join(
  import.meta.dirname,
  "../../test/fixtures/listenbrainz/metadata",
);

// Hand-picked songs, never rows from a real Streaming History: the repo is public
const SONGS = [
  { artist_name: "Big Thief", recording_name: "Not" },
  { artist_name: "Radiohead", recording_name: "Creep" },
  // Two credited artists
  { artist_name: "Queen & David Bowie", recording_name: "Under Pressure" },
  // Accented names
  { artist_name: "Sigur Rós", recording_name: "Hoppípolla" },
  { artist_name: "Beyoncé", recording_name: "Halo" },
  { artist_name: "Mitski", recording_name: "Nobody" },
  { artist_name: "Phoebe Bridgers", recording_name: "Motion Sickness" },
  // Spotify's title style, which an exact-only matcher may miss
  { artist_name: "Fleetwood Mac", recording_name: "Dreams - 2004 Remaster" },
  // Made up, so it won't match
  { artist_name: "Pale Harbor", recording_name: "Lanterns" },
];

async function main() {
  const proxy = await getPlatformProxy<Env>({
    persist: { path: LOCAL_STATE_PATH },
  });
  try {
    const env = proxy.env;
    const listenerId = await findOwner(env);
    const credentials = await listenBrainzCredentials({
      db: getDb(env),
      env,
      listenerId,
      now: new Date(),
    });
    if (!credentials) throw new Stop(MESSAGES.listenbrainz_not_connected);
    const { token } = credentials;

    const lookup = await send(token, "/1/metadata/lookup/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recordings: SONGS }),
    });
    const recordingMbids = (lookup as { recording_mbid?: string }[])
      .map(entry => entry.recording_mbid)
      .filter(mbid => mbid !== undefined);

    // ListenBrainz asks clients to stay at 1 request per second
    await new Promise(resolve => setTimeout(resolve, 1000));
    const params = new URLSearchParams({
      recording_mbids: recordingMbids.join(","),
      inc: "artist release",
    });
    const recording = await send(token, `/1/metadata/recording/?${params}`);

    await mkdir(FIXTURES_DIR, { recursive: true });
    await save(token, "lookup.json", lookup);
    await save(token, "recording.json", recording);
    console.log(
      `Saved ${SONGS.length} lookups (${recordingMbids.length} matched) to ${FIXTURES_DIR}`,
    );
  } finally {
    await proxy.dispose();
  }
}

async function send(
  token: string,
  pathAndQuery: string,
  init: RequestInit = {},
): Promise<unknown> {
  const response = await fetch(`${LISTENBRAINZ_API_URL}${pathAndQuery}`, {
    ...init,
    headers: {
      ...init.headers,
      Authorization: `Token ${token}`,
      "User-Agent": USER_AGENT,
    },
  });
  const limits = ["Limit", "Remaining", "Reset-In"]
    .map(name => `${name} ${response.headers.get(`X-RateLimit-${name}`)}`)
    .join(", ");
  console.log(`${response.status} ${pathAndQuery} (rate limit: ${limits})`);
  if (!response.ok) {
    throw new Stop(
      `ListenBrainz answered ${response.status}: ${await response.text()}`,
    );
  }
  // The browser check answers 200 with an HTML page
  if (!response.headers.get("Content-Type")?.includes("json")) {
    throw new Stop(
      "ListenBrainz answered with its browser check, not JSON. Try again in a few minutes.",
    );
  }
  return response.json();
}

// Only ListenBrainz's answers are saved, never the request, so the token stays out
async function save(token: string, name: string, body: unknown) {
  const file = path.join(FIXTURES_DIR, name);
  const text = await format(JSON.stringify(body, null, 2), {
    ...(await resolveConfig(file)),
    filepath: file,
  });
  if (text.includes(token)) throw new Stop(`${name} contains the token`);
  await writeFile(file, text);
}

main().catch((error: unknown) => {
  console.error(error instanceof Stop ? error.message : error);
  process.exitCode = 1;
});
