import { env } from "cloudflare:workers";
import { http, HttpResponse, type JsonBodyType } from "msw";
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
 * `withoutRelease` lists recordings answered with no release, `withoutArtists` with no artists, and `missingRecordings` not answered at all.
 */
export function listenBrainzMatches({
  knows = true,
  failLookup = () => false,
  failRecording = () => false,
  withoutRelease = [],
  withoutArtists = [],
  missingRecordings = [],
}: {
  knows?: boolean;
  failLookup?: (call: number) => boolean;
  failRecording?: (call: number) => boolean;
  withoutRelease?: string[];
  withoutArtists?: string[];
  missingRecordings?: string[];
} = {}): ListenBrainzLog {
  const log: ListenBrainzLog = {
    lookups: [],
    lookupAuthorizations: [],
    recordingRequests: [],
  };
  const recordingAnswer = (mbid: string) => {
    if (withoutRelease.includes(mbid))
      return { recording: { name: "No release" } };
    if (!withoutArtists.includes(mbid)) return RECORDINGS[mbid];
    const answer = { ...(RECORDINGS[mbid] as Record<string, unknown>) };
    delete answer.artist;
    return answer;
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
            .filter(
              mbid => mbid in RECORDINGS && !missingRecordings.includes(mbid),
            )
            .map(mbid => [mbid, recordingAnswer(mbid)]),
        ),
      );
    }),
  );
  return log;
}

const LISTENS_URL = "https://api.listenbrainz.org/1/user/:user/listens";

/** One made-up listen, written the way ListenBrainz answers it */
export type ListenSpec = {
  // Whole seconds, as ListenBrainz stores them
  at: Date;
  artist?: string;
  track: string;
  album?: string;
  musicService?: string;
  mapping?: {
    artistMbids: string[];
    // Same order as artistMbids
    artistNames?: string[];
    recordingMbid: string;
    releaseGroupMbid?: string;
  };
};

function apiListen(spec: ListenSpec, user: string) {
  const seconds = spec.at.getTime() / 1000;
  const { mapping } = spec;
  return {
    inserted_at: seconds + 5,
    listened_at: seconds,
    recording_msid: crypto.randomUUID(),
    track_metadata: {
      additional_info: {
        submission_client: "Web Scrobbler",
        ...(spec.musicService && { music_service: spec.musicService }),
      },
      artist_name: spec.artist ?? "Big Thief",
      track_name: spec.track,
      ...(spec.album && { release_name: spec.album }),
      ...(mapping && {
        mbid_mapping: {
          artist_mbids: mapping.artistMbids,
          ...(mapping.artistNames && {
            artists: mapping.artistNames.map((name, i) => ({
              artist_credit_name: name,
              artist_mbid: mapping.artistMbids[i],
              join_phrase: i < mapping.artistMbids.length - 1 ? " & " : "",
            })),
          }),
          recording_mbid: mapping.recordingMbid,
          recording_name: spec.track,
          ...(mapping.releaseGroupMbid && {
            release_group_mbid: mapping.releaseGroupMbid,
          }),
        },
      }),
    },
    user_name: user,
  };
}

export type ListensLog = {
  requests: {
    user: string;
    minTs: number;
    count: number;
    authorization: string | null;
  }[];
};

/**
 * ListenBrainz's listens for every user, answering as its server does: the `count` oldest after `min_ts`, sorted newest first.
 * `fail` picks calls (0-based) to answer with its response instead.
 */
export function listenBrainzListens(
  listens: ListenSpec[],
  {
    fail = () => undefined,
  }: { fail?: (call: number) => Response | undefined } = {},
): ListensLog {
  const log: ListensLog = { requests: [] };
  network.use(
    http.get(LISTENS_URL, ({ request, params }) => {
      const search = new URL(request.url).searchParams;
      const user = String(params.user);
      const minTs = Number(search.get("min_ts"));
      const count = Number(search.get("count"));
      const call = log.requests.length;
      log.requests.push({
        user,
        minTs,
        count,
        authorization: request.headers.get("Authorization"),
      });
      const failure = fail(call);
      if (failure) return failure;
      const page = listens
        .filter(listen => listen.at.getTime() / 1000 > minTs)
        .sort((a, b) => a.at.getTime() - b.at.getTime())
        .slice(0, count)
        .reverse()
        .map(listen => apiListen(listen, user));
      return HttpResponse.json({
        payload: {
          count: page.length,
          latest_listen_ts: 0,
          listens: page,
          oldest_listen_ts: 0,
          user_id: user,
        },
      });
    }),
  );
  return log;
}

const SIMILAR_URL = "https://labs.api.listenbrainz.org/similar-artists/json";

/** One made-up similar artist per name, most similar first, e.g. "Angel Olsen" -> mbid "mbid:angel-olsen" */
export function similarTo(seedMbid: string, ...names: string[]) {
  return names.map((name, i) => ({
    artist_mbid: mbidFor(name),
    name,
    comment: "",
    type: "Person",
    gender: null,
    score: 1000 - i,
    reference_mbid: seedMbid,
  }));
}

export function mbidFor(name: string) {
  return `mbid:${name.toLowerCase().replace(/\s+/g, "-")}`;
}

export type SimilarArtistsLog = { seedMbids: string[] };

/**
 * ListenBrainz's similar artists, answering each Seed's MBID with its list, or with none.
 * `answer` replaces every answer, e.g. a 503.
 */
export function listenBrainzSimilarArtists(
  lists: Record<string, JsonBodyType>,
  { answer }: { answer?: () => Response } = {},
): SimilarArtistsLog {
  const log: SimilarArtistsLog = { seedMbids: [] };
  network.use(
    http.get(SIMILAR_URL, ({ request }) => {
      const seedMbid =
        new URL(request.url).searchParams.get("artist_mbids") ?? "";
      log.seedMbids.push(seedMbid);
      if (answer) return answer();
      return HttpResponse.json(lists[seedMbid] ?? []);
    }),
  );
  return log;
}
