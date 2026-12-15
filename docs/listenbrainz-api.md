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

## Recording fixtures

Fixtures live in `test/fixtures/listenbrainz/`. Never commit a token: send it only in the header, and check that the response doesn't echo it.

```sh
curl -s -H "User-Agent: Loom/0.1.0 ( https://github.com/PoorBillyPilgrim/loom )" \
  -H "Authorization: Token $LB_TOKEN" \
  https://api.listenbrainz.org/1/validate-token
```
