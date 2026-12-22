import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { encryptToken } from "@/auth/crypto";
import { getDb } from "@/db/client";
import { connections } from "@/db/schema";
import lookup from "../fixtures/listenbrainz/metadata/lookup.json";
import recording from "../fixtures/listenbrainz/metadata/recording.json";
import { network } from "../network";

const LOOKUP_URL = "https://api.listenbrainz.org/1/metadata/lookup/";
const RECORDING_URL = "https://api.listenbrainz.org/1/metadata/recording/";

// ListenBrainz user tokens are UUIDs
export const LISTENBRAINZ_TOKEN = "6f1d2c3b-0a9e-4b8d-9c7f-1e2d3c4b5a69";

/** A ListenBrainz Connection as linking it stores it */
export async function insertListenBrainzConnection(
  listenerId: string,
  token = LISTENBRAINZ_TOKEN,
) {
  await getDb(env)
    .insert(connections)
    .values({
      id: `listenbrainz-${listenerId}`,
      listenerId,
      kind: "listenbrainz",
      externalAccountId: `lb-${listenerId}`,
      accessTokenEnc: await encryptToken(token, env.TOKEN_ENCRYPTION_KEY),
      linkedAt: new Date("2026-11-29T12:00:00Z"),
    });
}

type SentPair = { artist_name: string; recording_name: string };

export type ListenBrainzLog = {
  // Each lookup's entries, in the order sent
  lookups: SentPair[][];
  lookupAuthorizations: (string | null)[];
  // Each recording-metadata request's MBIDs
  recordingRequests: string[][];
};

// unidecode's spelling of Latin letters that have no accent to strip
const LATIN_LETTERS: Record<string, string> = {
  ø: "o",
  æ: "ae",
  œ: "oe",
  ß: "ss",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

// ListenBrainz's key: unidecode(re.sub(r"\W+", "", artist + track).lower()). Python's \w keeps "_"
function tidy(text: string) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[øæœßłđðþı]/gu, letter => LATIN_LETTERS[letter])
    .replace(/[^\p{L}\p{N}_]/gu, "");
}

const RECORDED_MATCHES = new Map(
  lookup
    .filter(entry => "recording_mbid" in entry)
    .map(entry => [
      tidy(entry.artist_name_arg + entry.recording_name_arg),
      entry,
    ]),
);

const RECORDINGS: Record<string, unknown> = recording;

const unavailable = () => new HttpResponse(null, { status: 503 });

/**
 * ListenBrainz's lookup and recording metadata, answering from the recorded fixtures.
 * `knows: false` answers every lookup with no match. `failLookup` and `failRecording` pick calls (0-based) to answer 503.
 * `withoutRelease` lists recordings answered with no release.
 */
export function listenBrainzMatches({
  knows = true,
  failLookup = () => false,
  failRecording = () => false,
  withoutRelease = [],
}: {
  knows?: boolean;
  failLookup?: (call: number) => boolean;
  failRecording?: (call: number) => boolean;
  withoutRelease?: string[];
} = {}): ListenBrainzLog {
  const log: ListenBrainzLog = {
    lookups: [],
    lookupAuthorizations: [],
    recordingRequests: [],
  };
  network.use(
    http.post(LOOKUP_URL, async ({ request }) => {
      const { recordings } = (await request.json()) as {
        recordings: SentPair[];
      };
      const call = log.lookups.length;
      log.lookups.push(recordings);
      log.lookupAuthorizations.push(request.headers.get("Authorization"));
      if (failLookup(call)) return unavailable();
      // Of entries that tidy alike, ListenBrainz gives the match to the last one only
      const lastWithKey = new Map(
        recordings.map((sent, index) => [
          tidy(sent.artist_name + sent.recording_name),
          index,
        ]),
      );
      return HttpResponse.json(
        recordings.map((sent, index) => {
          const echo = {
            artist_name_arg: sent.artist_name,
            recording_name_arg: sent.recording_name,
            release_name_arg: null,
            index,
          };
          const key = tidy(sent.artist_name + sent.recording_name);
          const match =
            knows && lastWithKey.get(key) === index
              ? RECORDED_MATCHES.get(key)
              : undefined;
          return match ? { ...match, ...echo } : echo;
        }),
      );
    }),
    http.get(RECORDING_URL, ({ request }) => {
      const mbids =
        new URL(request.url).searchParams.get("recording_mbids")?.split(",") ??
        [];
      const call = log.recordingRequests.length;
      log.recordingRequests.push(mbids);
      if (failRecording(call)) return unavailable();
      return HttpResponse.json(
        Object.fromEntries(
          mbids
            .filter(mbid => mbid in RECORDINGS)
            .map(mbid => [
              mbid,
              withoutRelease.includes(mbid)
                ? { recording: { name: "No release" } }
                : RECORDINGS[mbid],
            ]),
        ),
      );
    }),
  );
  return log;
}
