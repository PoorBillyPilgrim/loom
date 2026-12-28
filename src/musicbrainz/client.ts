import { type } from "arktype";
import { artistNameKey } from "@/core/artist-name";
import { LoomError } from "@/core/errors";
import type { Clock } from "@/listenbrainz/client";
import { USER_AGENT } from "@/user-agent";

const MUSICBRAINZ_API_URL = "https://musicbrainz.org/ws/2";
// MusicBrainz allows each client 1 request per second
const MIN_GAP_MS = 1000;
// MusicBrainz sheds load with a 503 and Retry-After: 1. Longer waits would hold up the page
const MAX_RETRY_AFTER_SECONDS = 2;
const SEARCH_LIMIT = "25";

const SearchAnswer = type({
  artists: type({ id: "string", name: "string" }).array(),
});

/** Keeps MusicBrainz requests at most 1 per second */
export type Gate = {
  wait: () => Promise<void>;
  holdFor: (ms: number) => void;
};

const realClock: Clock = {
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  now: () => Date.now(),
};

export function createGate(clock: Clock = realClock): Gate {
  let nextAt = -Infinity;
  return {
    // Takes its turn before waiting, so two Explorations at once still go a second apart
    wait: async () => {
      const now = clock.now();
      const at = Math.max(nextAt, now);
      nextAt = at + MIN_GAP_MS;
      if (at > now) await clock.sleep(at - now);
    },
    holdFor: ms => {
      nextAt = Math.max(nextAt, clock.now() + ms);
    },
  };
}

// Every Exploration in this Worker shares one
const sharedGate = createGate();

export type MusicBrainzArtist = { mbid: string; name: string };

// Inside a quoted Lucene phrase only " and \ need escaping
function phrase(text: string): string {
  return `"${text.replace(/[\\"]/g, char => `\\${char}`)}"`;
}

async function send(url: URL, gate: Gate): Promise<Response | null> {
  await gate.wait();
  try {
    return await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
  } catch {
    return null;
  }
}

function retryAfterSeconds(response: Response): number | undefined {
  const value = response.headers.get("Retry-After")?.trim() ?? "";
  return /^\d+$/.test(value) ? Number(value) : undefined;
}

function unavailable(cause: string): LoomError {
  console.warn(`MusicBrainz isn't responding to an artist search: ${cause}`);
  return new LoomError("musicbrainz_unavailable");
}

/** The one MusicBrainz Artist with this name, or null when there are none or several */
export async function findArtist(
  name: string,
  { gate = sharedGate }: { gate?: Gate } = {},
): Promise<MusicBrainzArtist | null> {
  const url = new URL(`${MUSICBRAINZ_API_URL}/artist`);
  url.search = new URLSearchParams({
    query: `artist:${phrase(name)}`,
    fmt: "json",
    limit: SEARCH_LIMIT,
  }).toString();

  let response = await send(url, gate);
  const retryAfter = response ? retryAfterSeconds(response) : undefined;
  if (
    response &&
    response.status >= 500 &&
    retryAfter !== undefined &&
    retryAfter <= MAX_RETRY_AFTER_SECONDS
  ) {
    gate.holdFor(retryAfter * 1000);
    response = await send(url, gate);
  }

  if (!response) throw unavailable("no response");
  if (response.status >= 500) throw unavailable(String(response.status));
  if (!response.ok) {
    throw new Error(`MusicBrainz answered ${response.status} to ${url}`);
  }
  const answer = SearchAnswer(await response.json().catch(() => null));
  if (answer instanceof type.errors) throw unavailable(answer.summary);

  const key = artistNameKey(name);
  const sameName = answer.artists.filter(
    artist => artistNameKey(artist.name) === key,
  );
  return sameName.length === 1
    ? { mbid: sameName[0].id, name: sameName[0].name }
    : null;
}
