# Loom

Loom shows a Listener their listening habits and gathers music recommendations from outside services into one place, where they decide what to keep, then sends keepers to their streaming service and points to the artist on Bandcamp.

## People

**Listener**:
A person invited to Loom who signs in with their Google account. Loom has at most 25.
_Avoid_: User, account, member

**Owner**:
The Listener who runs Loom on their own Mac. Some things, e.g. Streaming History, are only for the Owner.
_Avoid_: App owner, admin, maintainer

**Invite**:
An email address allowed to sign in to Loom. Only Invited people can become Listeners.
_Avoid_: Allowlist, whitelist, signup

**Connection**:
An outside account a Listener links to Loom: Spotify or ListenBrainz. Connections supply Listens, Known Items, or a Loom Playlist. None is used to sign in. At most five Listeners can connect Spotify.
_Avoid_: Integration, login, linked account

**Disconnect**:
Unlinking one Connection. Loom deletes everything it got from that Connection and keeps the Listener's Triage decisions. MusicBrainz IDs and names that ListenBrainz looked up for the Listener's Plays stay, since they are MusicBrainz's, not the Listener's.
_Avoid_: Unlink, remove, log out

**Leave**:
A Listener leaving Loom. Everything Loom holds about them is deleted immediately, with no grace period.
_Avoid_: Deactivate, Disconnect, delete account

## Listening

**Play**:
One time a Listener started a Track, at a moment in time. A Play is either a Listen or a Skip.
_Avoid_: Stream, track play

**Listen**:
A Play of 30 seconds or more.
_Avoid_: Scrobble, stream

**Skip**:
A Play the Listener moved on from in under 30 seconds. A Skip is never counted as a Listen.
_Avoid_: Short play, partial listen

**Streaming History**:
The file of every play Spotify sends a Listener on request. Loom's most detailed record of their Plays.
_Avoid_: Export, data download, extended history

**Catch-up**:
Loom re-reading the Listener's recent ListenBrainz listens to pick up plays that arrived late, new MusicBrainz matches, and deletions. Runs about once a month.
_Avoid_: Export, sync, refresh

**Top List**:
A Listener's most-Listened Artists, Albums, or Tracks over a Range. A Listen of a Track credited to several Artists counts for each of them.
_Avoid_: Chart, stats, leaderboard

**Range**:
The stretch of time a Top List covers, in the Listener's time zone: this week (from Monday), this month or this year so far; the last 7, 30 or 365 days, counting today; or all time.
_Avoid_: Period, window, timeframe

**Span**:
The first choice in picking a Range: week, month, year, or all time. Each Span but all time pairs a so-far Range with a last-N-days one, e.g. month is this month or the last 30 days.
_Avoid_: Period, unit

**Anchor**:
The second choice in picking a Range: this, counting from the start of the week, month or year, or last, counting back 7, 30 or 365 days from today. All time has no Anchor to choose.
_Avoid_: Side, rolling, calendar

**Player**:
Loom's built-in player, on every page, which plays Artists, Albums, and Tracks on Spotify for a Listener with Spotify Premium. Everything it plays is a real Play.
_Avoid_: Audio player, Spotify player, Now playing

## Chat

**Chat**:
A Listener asking Loom about their listening in their own words. Loom answers only from what it looks up about their Listens, and can start Explorations for them. It may talk about music from what its model knows, but keeps that apart from the counts and never recommends from it.
_Avoid_: Conversation, search, query, prompt

## Recommendations

**Recommendation**:
One Catalog Item suggested to a Listener, carrying one or more Reasons. The more Reasons it has, the higher it ranks.
_Avoid_: Suggestion, rec, pick

**Reason**:
One Source suggesting a Catalog Item because of one Seed, e.g. "ListenBrainz: similar to Big Thief".
_Avoid_: Match, hit, signal

**Catalog Item**:
An Artist, Album, or Track listed in MusicBrainz. Playlists are never Catalog Items, and suggestions Loom can't find in MusicBrainz are dropped.
_Avoid_: Entity, media, content

**Source**:
An outside service that produces Recommendations, e.g. ListenBrainz, or MusicBrainz through relationships between artists.
_Avoid_: Provider, feed, integration

**Seed**:
The Artist, Track, or Genre a Source starts from when suggesting something, e.g. Big Thief. An Album used as a Seed stands in for its Artist.
_Avoid_: Basis, input, origin

**Genre**:
A genre from MusicBrainz's curated genre list, e.g. "shoegaze". Free-form tags such as "seen live" are not Genres.
_Avoid_: Tag, category, style

**Exploration**:
An on-demand request where the Listener picks a Seed and Loom asks the Sources for Recommendations right away.
_Avoid_: Search, query

**Digest**:
A batch of up to about 30 new Recommendations built from the Listener's recent Listens. It runs every Monday morning, and the Listener can also run one on demand. A Listener with no listening Connection gets no Digest.
_Avoid_: Feed, weekly, report

## Triage

**Inbox**:
The Recommendations a Listener has not triaged yet.
_Avoid_: Queue, feed

**Triage**:
Deciding what happens to a Recommendation: Keep, Dismiss, or Snooze. Loom remembers every decision.
_Avoid_: Review, rate

**Keep**:
Accepting a Recommendation. A kept Track goes to the Loom Playlist. A kept Artist or Album is followed or saved on Spotify when Spotify is connected, and otherwise recorded with its Bandcamp Link.
_Avoid_: Save, like, approve

**Dismiss**:
Rejecting a Recommendation so that no Source can bring the same Catalog Item back. Dismissing an Artist also blocks their Albums and Tracks.
_Avoid_: Delete, hide, skip

**Snooze**:
Setting a Recommendation aside until the next Digest.
_Avoid_: Later, defer, remind

**Known Item**:
A Catalog Item the Listener already knows: one they've kept, have a few Listens of, or have on Spotify (a followed Artist, a saved Album, or a Track in Liked Songs or the Loom Playlist). Known Items never reach the Inbox.
_Avoid_: Duplicate, owned

**Not on Spotify**:
A Recommendation whose Catalog Item Loom could not confidently find on Spotify. It can still be kept; keeping it records it and shows its Bandcamp Link. Only applies to Listeners with Spotify connected.
_Avoid_: Unmatched, missing

## Destinations

**Loom Playlist**:
The playlist where Loom puts a Listener's kept Tracks: on Spotify when Spotify is connected, otherwise on ListenBrainz. On Spotify it is kept apart from Liked Songs on purpose.
_Avoid_: Inbox playlist, Liked Songs

**Export**:
A file of the Tracks a Listener kept since their last Export, for moving into Spotify or another streaming service with a converter such as TuneMyMusic.
_Avoid_: Download, backup

**Bandcamp Link**:
A link to an Artist's Bandcamp page, so the Listener can buy music and merch there.
_Avoid_: Bandcamp integration, wishlist
