# Loom reads the owner's Streaming History

Loom imports the app owner's Streaming History, the file of every play Spotify sends on request, as its main record of their Listens, and Loom's local model may read it in a Conversation. This goes against ADR 0001. Spotify's Developer Terms define Spotify Content as anything made available "through the Spotify Platform, Spotify Service or by Spotify", including user data, and ban "ingesting Spotify Content into a machine learning or AI model". Loom uses Spotify's API, so those terms bind it, and the file plausibly counts. We accept that risk for the play lengths, Skips, shuffle, and start and end reasons that ListenBrainz doesn't record.

- Only the app owner's file, and only while Loom runs locally. Revisit before deploying or inviting anyone: a friend's file would put their data, and the Spotify app they share, at the same risk.
- The model still never sees what Loom fetches through its Spotify Connection: top artists, followed Artists, saved Albums, Liked Songs, or names and images from the API.
- Streaming History is authoritative for the period it covers. After its last play, Loom mirrors ListenBrainz: fetches keep it current, and a monthly Catch-up picks up late plays, MBIDs ListenBrainz matched later, and deletions. ADR 0012 replaces the monthly ListenBrainz export this first named. This replaces ADR 0010's one-time ListenBrainz export upload.
- A newer Streaming History replaces only the ListenBrainz Listens that came from Spotify inside its period. Plays ListenBrainz got from other players stay.
- Streaming History Listens get MBIDs at import from ListenBrainz's metadata lookup, the same matcher ListenBrainz runs on its own listens, so they agree with fetched Listens. This sends artist and track names to ListenBrainz, which already holds these plays. Rows it can't match keep their names (ADR 0007).
- Plays under 30 seconds become Skips, not Listens. IP addresses, podcasts, audiobooks, videos and private-session plays aren't imported.

## Considered Options

- **Leave the file out** and keep ADR 0010's ListenBrainz export. Rejected: no Skips or play lengths.
- **Use it for Top Lists but never the model.** Rejected: the same section of the terms bans deriving listening metrics from Spotify Content, so this removes little of the risk.
