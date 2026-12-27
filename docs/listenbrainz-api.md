# ListenBrainz API

How ListenBrainz's API behaves where Loom depends on it. Base URL `https://api.listenbrainz.org`. Every path starts with the API version, e.g. `/1/validate-token`. See `src/listenbrainz/client.ts`.

## User-Agent

ListenBrainz requires a User-Agent with a way to reach the app's maintainer, and may block requests without one. Loom sends `Loom/<version> ( https://github.com/PoorBillyPilgrim/loom )`, with the version from `package.json`, e.g. `Loom/0.1.0`.

## Tokens

There's no OAuth for third-party apps. A Listener copies their user token from https://listenbrainz.org/settings/ and Loom sends it as `Authorization: Token <token>`.

`GET /1/validate-token` checks one. Checked live on 2026-11-29:

- Valid: 200 `{"code":200,"message":"Token valid.","valid":true,"user_name":"…"}`
- **Invalid is also a 200**, not a 401: `{"code":200,"message":"Token invalid.","valid":false}`
- No `Authorization` header: 400 `{"code":400,"error":"You need to provide an Authorization token."}`

`user_name` is the ListenBrainz username. Loom stores it as the Connection's `external_account_id` for later calls such as `/1/user/{user_name}/listens`.

## Rate limits

A 429 means the rate limit was hit. Every response carries `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset-In` (seconds, which ListenBrainz recommends over `X-RateLimit-Reset`) and `X-RateLimit-Reset`. There's no `Retry-After`. Validating a token was 30 requests per window with a fake token.

Loom doesn't retry a 429 while the Listener waits. It shows "ListenBrainz is busy. Try again in a minute." A 5xx or a failed request shows "ListenBrainz isn't responding. Try again later."

Matching Streaming History to MusicBrainz is the exception, because it runs for minutes while the Upload page shows progress. It keeps requests at least 1 second apart and waits `X-RateLimit-Reset-In` when `X-RateLimit-Remaining` reaches 0. On a 429 it waits `X-RateLimit-Reset-In` and carries on, up to 3 times in a row, then stops with "ListenBrainz is busy. Try again in a minute." A 5xx, a failed request or the browser check is tried again after 5, 15 and 45 seconds before the run stops with "ListenBrainz isn't responding. Try again later." Plays matched before it stopped stay matched. A 401 means ListenBrainz no longer accepts the token, e.g. the Listener reset it, and the Upload page asks them to link ListenBrainz again. A user token doesn't raise the limit. On 2026-12-21 a token got 30 requests per window, with `Reset-In` counting down from about 10 seconds.

## Browser check

Since December 2026, ListenBrainz sometimes answers an API request with a **200** HTML page, "Verifying your browser", instead of JSON. It's a proof-of-work script meant for browsers, which an API client can't pass. It comes and goes, and it can hit requests that carry a valid token and stay within the rate limit. The same request a few minutes later can get JSON. Seen on 2026-12-14 from `GET /1/stats/user/{user_name}/artists`. A recorded copy is `test/fixtures/listenbrainz/browser-check.html`.

Loom treats any 200 response that isn't JSON (by `Content-Type`) as ListenBrainz not responding, with the same message as a 5xx. It doesn't try to pass the check.

## Stats

`ask()`'s tools read a Listener's top Artists, Albums and Tracks from ListenBrainz's precomputed stats. See `src/listenbrainz/stats.ts`. Checked live on 2026-11-30:

- `GET /1/stats/user/{user_name}/artists`, `/release-groups` (Loom's Albums) and `/recordings` (Loom's Tracks). Loom sends `range` and `count=25`. `offset` exists but Loom doesn't use it.
- They're public, so no token is needed. Loom sends the Listener's token anyway.
- `range` is one of `this_week`, `this_month`, `this_year`, `week`, `month`, `quarter`, `year`, `half_yearly`, `all_time` (the default). ListenBrainz works out the dates itself: the `this_` ranges are the period so far, and the others are the last complete one. Any other value is a 400 `{"code":400,"error":"Invalid range: nope"}`.
- **204 with an empty body** means ListenBrainz hasn't computed that range's stats yet. It isn't an error. Loom tells the model "ListenBrainz hasn't computed stats for this range yet. Recent or imported Listens can take a while to show up in stats."
- **Stats lag behind Listens.** On 2026-12-03, an account with imported Listens had stats only for `week` and `month`, last updated that day. The other seven ranges, `all_time` included, were 204. Tyler has seen imported Listens take up to two weeks to show up in stats, though Listen counts appear right away. Not documented by ListenBrainz.
- 404 means the user doesn't exist, e.g. the linked account was deleted or renamed. Loom ends the Conversation with "Loom can't find your ListenBrainz account. Link it again on the Connections page."

The body is `{ "payload": { … } }`, with `count`, `offset`, `range`, `from_ts`, `to_ts`, `last_updated`, `user_id` and a total, e.g. `total_artist_count`, plus one list:

| Endpoint         | List             | Name                 | MBID                           | Also                                                                                                                               |
| ---------------- | ---------------- | -------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `artists`        | `artists`        | `artist_name`        | `artist_mbid`, optional        |                                                                                                                                    |
| `release-groups` | `release_groups` | `release_group_name` | `release_group_mbid`, optional | `artist_name`, `artist_mbids`, `artists`, `caa_id`, `caa_release_mbid`                                                             |
| `recordings`     | `recordings`     | `track_name`         | `recording_mbid`, optional     | `artist_name`, `artist_mbids` (may be `[]`), `artists`, `release_name`, `release_mbid` (may be `""`), `caa_id`, `caa_release_mbid` |

Every row has `listen_count`.

- **Artist rows have a single `artist_mbid`**, not the `artist_mbids` list that Albums and Tracks carry.
- Any MBID can be missing when ListenBrainz couldn't match the listen. Loom sends `null` then.

## Listens

Loom fetches a Listener's new listens, and runs each Catch-up (ADR 0012), with `GET /1/user/{user_name}/listens`. ListenBrainz's docs say: "To retrieve a user's entire listening history, use the export API. Do not scrape or paginate through the user's entire history using the listens endpoint. Use that endpoint for recent listens, bounded queries, and incremental updates after importing an export." They also ask for no more than one call per second. Read from ListenBrainz's server source on 2026-12-22 (metabrainz/listenbrainz-server `48bfcd62`), and the response's shape checked live the same day:

- **`min_ts` means strictly after**, in whole UNIX seconds. `max_ts` means strictly before. Loom sends only `min_ts`.
- **`count` defaults to 25 and tops out at 1,000.** A larger value is quietly cut to 1,000.
- **With only `min_ts`, it returns the oldest listens after it**, i.e. the `count` closest to `min_ts`. Each page is still sorted newest first.
- **Paging forward**: the next `min_ts` is the page's newest `listened_at`, which is `listens[0].listened_at`. Stop at a page with fewer than `count` listens. Several listens can share one second, and a full page can end partway through it. So after a full page Loom uses `newest − 1`, and the unique key drops the repeats. More than 1,000 listens in one second would skip the rest of that second. That's fine for one Listener.
- **Late listens**: a listen can reach ListenBrainz after a newer one, e.g. from a phone syncing offline plays. So each fetch starts a day before Loom's newest Play, and the unique key drops the repeats. It never starts before the Streaming History's last play, or before linking without one. The monthly Catch-up (ADR 0012) picks up anything later.
- **No token needed and no 401.** The endpoint never checks the token. Loom sends it anyway, since ListenBrainz says token requests may get higher limits. A rejected token only shows up on endpoints that need one, e.g. `POST /1/metadata/lookup/`.
- 404 means the user doesn't exist. Loom shows "Loom can't find your ListenBrainz account. Link it again on the Connections page."
- Playing-now listens aren't included.
- Answers are cached for an hour per user, `min_ts`, `max_ts` and `count`, but new or deleted listens clear the cache. The automatic MBID mapper doesn't seem to clear it, so a late match can take an hour to show on the same query.

The body is `{ "payload": { "count", "listens", "latest_listen_ts", "oldest_listen_ts", "user_id" } }`. `latest_listen_ts` and `oldest_listen_ts` cover the user's whole history, not the page, and are 0 when they have no listens. Each listen has:

- `listened_at`, in whole seconds, plus `inserted_at`, `recording_msid` and `user_name`.
- `track_metadata`: `artist_name`, `track_name` and `release_name` as submitted, and `additional_info` with whatever the player sent, e.g. `music_service`, `submission_client`, `duration_ms` or `origin_url`.
- `track_metadata.mbid_mapping`, **only when ListenBrainz has matched the listen**. A listen not matched yet looks the same as one that can't be matched. It has `recording_mbid` always, and `recording_name`, `release_mbid`, `release_group_mbid`, `artist_mbids` and `artists[]` (`artist_mbid`, `artist_credit_name`, `join_phrase`) when known. Unlike the metadata lookup, it can include the release group, but not always: on 2026-12-22, 5 of 70 matched listens had no `release_mbid` or `release_group_mbid`. Loom fills those from `GET /1/metadata/recording/` (see Metadata lookup).
- Loom stores each credited Artist's name from `artists[].artist_credit_name`, matched to `artist_mbids` by `artist_mbid`. If any MBID has no name, or `artists` isn't the expected shape, the Listen keeps its MBIDs without names rather than failing the page.
- Loom reads an optional field sent as `null` (`release_name`, `additional_info`, `mbid_mapping`, `artist_mbids`, `release_group_mbid`) as missing. Not seen live, but rejecting it would fail every later fetch from the same `min_ts`. A missing or null `listened_at`, `artist_name` or `track_name` still fails the page, since Loom can't store a Play without them.

**ListenBrainz stamps Spotify plays with when playback stopped.** Both of its Spotify importers set `music_service` to `spotify.com`. Its Streaming History importer uses the file's `ts` as `listened_at` without subtracting `ms_played`. Its live importer uses `played_at` from Spotify's recently-played endpoint. Loom stamps a Play with when playback started (ADR 0011). So ListenBrainz's copy of a Streaming History play is stamped later than Loom's, and the unique key can't match the two. A fetch drops `spotify.com` listens stamped at or before the end of the Streaming History's period.

## Metadata lookup

Loom matches Streaming History Plays to MusicBrainz with ListenBrainz's metadata lookup (ADR 0011). Checked live on 2026-12-21, and against the server source (`listenbrainz/webserver/views/metadata_api.py`). Recorded copies are in `test/fixtures/listenbrainz/metadata/`.

`POST /1/metadata/lookup/` matches up to 50 names per request:

- **A token is required**, as `Authorization: Token <token>`. Without it the answer is a 401. ListenBrainz added this in December 2025 because of AI scrapers.
- The body is `{"recordings": [{"artist_name": "…", "recording_name": "…"}]}`. `release_name` is optional. **Leave the key out rather than sending null**: the server reads null as a name and fails the whole batch with a 500.
- More than 50 entries, or an empty or missing artist or track name, is a 400 for the whole request. **Empty means `""`**: names aren't trimmed, so a whitespace-only name passes, tidies to nothing and comes back as a no match. Loom guards every 400 the lookup can raise before sending.
- **The 250-character limit covers the artist, track and album names added together**, counted in characters, not bytes. One entry over it is a 400 for the whole batch, so Loom never sends one.
- The answer is an array in the order sent, and every entry has an `index`. A match has `artist_mbids` (several for a shared credit, e.g. "Queen & David Bowie"), `artist_credit_name`, `recording_mbid`, `recording_name`, `release_mbid` and `release_name`. **A no match is still there**, with only the `*_arg` echo fields and `index`.
- There's no confidence score.
- **Names are compared after tidying**: the key is `unidecode(re.sub(r"\W+", "", artist + track).lower())` (`listenbrainz/db/listen_mapping.py`). Spaces and punctuation go, `_` stays, and unidecode spells accented letters and other scripts in Latin letters (e.g. "ø" → "o", "ß" → "ss"). Two entries in one batch with the same key collide, and **only the last gets the match**. The others come back as no match. So Loom sends each tidied name once. Loom folds accents and the Latin letters unidecode spells differently, but not other scripts, where a missed collision waits for the 7-day retry.
- **Matching is exact-only for now.** ListenBrainz switched off its fuzzy stage in December 2025, both for this lookup and for its own listens. "Fleetwood Mac – Dreams - 2004 Remaster", Spotify's title style, comes back unmatched.
- Sending `release_name` adds an artist+track+album step before artist+track. ListenBrainz ignores the album for its own listens, so Loom leaves it out to agree with them. Without it, `release_mbid` is the recording's canonical release.

**No release group or Artist names come back.** Loom gets them from `GET /1/metadata/recording/?recording_mbids=<mbid>,<mbid>&inc=artist%20release`, which needs no token and takes up to 1,000 MBIDs. **Loom sends at most 50 per request.** ListenBrainz answers **502** once the path and query pass about 3.8 KB: checked on 2026-12-26 with commas sent as `%2C`, as `URLSearchParams` writes them, 95 MBIDs (3,759 bytes) got a 200 and 100 MBIDs (3,947 bytes) a 502, whatever the `inc`. The same 100 with plain commas got a 200. 50 MBIDs is about 2 KB. The answer is an object keyed by recording MBID. Its `release` has `mbid`, `name`, `release_group_mbid`, `album_artist_name`, `year`, `caa_id` and `caa_release_mbid`. It's the same canonical release as the lookup's `release_mbid` (checked on all 7 recorded matches), and the same one ListenBrainz puts in a listen's `mbid_mapping`.

With `inc=artist`, each recording also has `artist`: `name` (the whole credit, e.g. "Queen & David Bowie"), `artist_credit_id`, and `artists[]` in credit order, each with `artist_mbid`, `name`, `join_phrase`, and extras Loom ignores (`area`, `begin_year`, `type`, `rels`…). `name` is the Artist's MusicBrainz name, not the credited spelling that `artist_credit_name` gives on a listen. Loom stores the credited spelling on Streaming History Plays too, cut from the whole credit: in MusicBrainz it's each credited name followed by its `join_phrase`, e.g. "Queen" + " & " + "David Bowie". When the cut isn't clear, e.g. a name holding its own join phrase or a join phrase missing from the credit, Loom keeps the MusicBrainz names. In all 7 recorded matches the MusicBrainz names already spell the credit. A recording missing from the answer, or answered without a usable `artist`, gets no names (`[]`), so matching doesn't keep asking. Checked on the 7 recorded matches, 2026-12-26.

`npm run record:listenbrainz-lookup` re-records both fixtures with the Owner's token from the local D1. It saves only the answers.

## Recording fixtures

Fixtures live in `test/fixtures/listenbrainz/`. Never commit a token: send it only in the header, and check that the response doesn't echo it.

```sh
curl -s -H "User-Agent: Loom/0.1.0 ( https://github.com/PoorBillyPilgrim/loom )" \
  -H "Authorization: Token $LB_TOKEN" \
  https://api.listenbrainz.org/1/validate-token
```
