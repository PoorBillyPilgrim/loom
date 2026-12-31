# The Player plays through Spotify's Web Playback SDK

The Player turns Loom's browser tab into a Spotify device with the Web Playback SDK, so it plays full Tracks and Loom controls what plays. Spotify requires Premium for the SDK and for starting playback through the Web API, so only Listeners with Spotify connected and Premium get a Player. There's no fallback for anyone else. The Player needs the `streaming`, `user-modify-playback-state` and `user-read-playback-state` scopes, so existing Spotify Connections must reconnect.

Spotify removed an Artist's top tracks from the Web API in February 2026. Playing an Artist hands Spotify the Artist and shows what Spotify queued up next, so Spotify chooses what plays, not Loom.

## Considered Options

- **ListenBrainz's player** (`POST /player/`). Rejected: it builds a temporary playlist that plays on listenbrainz.org. Loom can't embed or control it, and its Spotify playback needs Premium too.
- **Spotify's embed widget.** Rejected: Spotify doesn't document whether it plays full Tracks or previews, and it gives Loom little control over what plays.
- **YouTube embeds.** Rejected: finding videos uses up YouTube's search quota, and matching a Track to a video is unreliable.
- **ListenBrainz's popular recordings for an Artist, matched to Spotify one by one.** Rejected for now: a Spotify search per Track, and some wouldn't match. Spotify's own choice never misses.

## Consequences

Everything the Player plays is a real Play on Spotify. It reaches Streaming History, ListenBrainz and the Top Lists, and can seed a Digest. Loom doesn't try to filter those out.
