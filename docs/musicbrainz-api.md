# MusicBrainz API

How MusicBrainz's API behaves where Loom depends on it. Base URL `https://musicbrainz.org/ws/2`. See `src/musicbrainz/client.ts`.

Loom calls MusicBrainz to identify a Seed that arrives with only a name, e.g. from Spotify top artists or search, before asking ListenBrainz for similar artists (ADR 0009). A Seed that already has a MusicBrainz ID skips it.

## User-Agent and rate limit

MusicBrainz asks for a User-Agent that names the app and a way to reach its maintainer, and allows each client **1 request per second**. Loom sends the same User-Agent as to ListenBrainz, `Loom/<version> ( https://github.com/PoorBillyPilgrim/loom )`, and keeps its requests at least a second apart across every Exploration in the running Worker. No token or account is needed.

## Busy

MusicBrainz sheds load with a **503** and a JSON body, e.g. `{"error": "The MusicBrainz web server is currently busy. Please try again later."}`, and a `Retry-After` header, seen as `1`. On 2026-12-28 about half of the searches got one, with `x-ratelimit-who: search-shed` or `global`. Successful answers carry `x-ratelimit-limit`, `x-ratelimit-remaining` and `x-ratelimit-reset`.

Loom tries a 503 or other 5xx once more when `Retry-After` is 2 seconds or less, waiting at least the second its rate limit needs. Any other 5xx, a second failure, a failed request or an answer of the wrong shape shows "MusicBrainz isn't responding. Try again later." A 4xx means Loom sent a bad query, and fails as a plain error.

## Artist search

`GET /artist?query=artist:"<name>"&fmt=json&limit=25`. The query is Lucene syntax. Inside the quoted phrase, Loom escapes `"` and `\` with a backslash. The `artist` field ignores diacritics, so "Sigur Ros" finds "Sigur Rós".

The answer is `{ created, count, offset, artists: [...] }`. Each artist has `id` (its MBID), `name`, `score` (0–100, MusicBrainz's ranking), `sort-name`, and often `disambiguation`, `type`, `country`, `area`, `life-span`, `aliases` and `tags`.

The phrase also matches longer names, e.g. "Approaching Nirvana". Loom keeps only results whose name tidies the same as the Seed's (`artistNameKey` in `src/core/artist-name.ts`), and accepts the Seed only when **exactly one** does. **Common names are refused**: on 2026-12-28, 8 of the 43 results for "Nirvana" were named exactly "Nirvana", with scores 100, 75, 61, 61, 60, 60, 60 and 60. Loom doesn't pick by score (ADR 0007).

## Recording fixtures

Fixtures live in `test/fixtures/musicbrainz/search/`. Retry after a few seconds when MusicBrainz answers 503, then run `npx prettier --write` on the file.

```sh
curl -sG -H "User-Agent: Loom/0.3.0 ( https://github.com/PoorBillyPilgrim/loom )" \
  --data-urlencode 'query=artist:"Big Thief"' \
  --data-urlencode fmt=json --data-urlencode limit=25 \
  https://musicbrainz.org/ws/2/artist > test/fixtures/musicbrainz/search/big-thief.json
```

`nirvana.json` searches "Nirvana", and `sigur-ros.json` searches "Sigur Ros", without the accent.
