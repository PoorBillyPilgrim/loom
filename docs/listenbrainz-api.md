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

## Recording fixtures

Fixtures live in `test/fixtures/listenbrainz/`. Never commit a token: send it only in the header, and check that the response doesn't echo it.

```sh
curl -s -H "User-Agent: Loom/0.1.0 ( https://github.com/PoorBillyPilgrim/loom )" \
  -H "Authorization: Token $LB_TOKEN" \
  https://api.listenbrainz.org/1/validate-token
```
