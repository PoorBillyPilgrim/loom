import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

export const listeners = sqliteTable("listeners", {
  id: text("id").primaryKey(),
  googleSub: text("google_sub").notNull().unique(),
  email: text("email").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const invites = sqliteTable("invites", {
  email: text("email").primaryKey(),
});

export const connections = sqliteTable(
  "connections",
  {
    id: text("id").primaryKey(),
    listenerId: text("listener_id")
      .notNull()
      .references(() => listeners.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["spotify", "listenbrainz"] }).notNull(),
    externalAccountId: text("external_account_id").notNull(),
    // Null once Spotify's 6-month authorization runs out; the Listener must reconnect
    accessTokenEnc: text("access_token_enc"),
    refreshTokenEnc: text("refresh_token_enc"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenIssuedAt: integer("refresh_token_issued_at", {
      mode: "timestamp_ms",
    }),
    linkedAt: integer("linked_at", { mode: "timestamp_ms" }).notNull(),
    // ListenBrainz only: when Loom last finished fetching new Listens
    listensFetchedAt: integer("listens_fetched_at", { mode: "timestamp_ms" }),
  },
  table => [
    unique("connections_listener_kind_unique").on(table.listenerId, table.kind),
    unique("connections_kind_account_unique").on(
      table.kind,
      table.externalAccountId,
    ),
  ],
);

export const sessions = sqliteTable("sessions", {
  idHash: text("id_hash").primaryKey(),
  listenerId: text("listener_id")
    .notNull()
    .references(() => listeners.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/** Listens and Skips, from Streaming History or ListenBrainz */
export const plays = sqliteTable(
  "plays",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    listenerId: text("listener_id")
      .notNull()
      .references(() => listeners.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["listen", "skip"] }).notNull(),
    source: text("source", {
      enum: ["streaming_history", "listenbrainz"],
    }).notNull(),
    // ListenBrainz's additional_info.music_service, e.g. "spotify.com"
    musicService: text("music_service"),
    // When playback started
    listenedAt: integer("listened_at", { mode: "timestamp_ms" }).notNull(),
    trackName: text("track_name").notNull(),
    artistName: text("artist_name").notNull(),
    albumName: text("album_name"),
    spotifyTrackUri: text("spotify_track_uri"),
    msPlayed: integer("ms_played"),
    reasonStart: text("reason_start"),
    reasonEnd: text("reason_end"),
    shuffle: integer("shuffle", { mode: "boolean" }),
    skipped: integer("skipped", { mode: "boolean" }),
    offline: integer("offline", { mode: "boolean" }),
    platform: text("platform"),
    connCountry: text("conn_country"),
    // From MusicBrainz, when ListenBrainz matched the Play. Several artists when a track credits several
    artistMbids: text("artist_mbids", { mode: "json" }).$type<string[]>(),
    // Same order as artistMbids, e.g. ["Queen", "David Bowie"]. Null unless every credited Artist is named
    artistNames: text("artist_names", { mode: "json" }).$type<string[]>(),
    recordingMbid: text("recording_mbid"),
    releaseGroupMbid: text("release_group_mbid"),
  },
  table => [
    unique("plays_listener_listened_at_track_unique").on(
      table.listenerId,
      table.listenedAt,
      table.trackName,
    ),
    index("plays_listener_names_idx").on(
      table.listenerId,
      table.artistName,
      table.trackName,
    ),
  ],
);

/** What ListenBrainz's metadata lookup answered for each artist and track name in a Listener's Streaming History */
export const playLookups = sqliteTable(
  "play_lookups",
  {
    listenerId: text("listener_id")
      .notNull()
      .references(() => listeners.id, { onDelete: "cascade" }),
    artistName: text("artist_name").notNull(),
    trackName: text("track_name").notNull(),
    // too_long: over ListenBrainz's 250-character limit, so never sent
    status: text("status", {
      enum: ["matched", "no_match", "too_long"],
    }).notNull(),
    artistMbids: text("artist_mbids", { mode: "json" }).$type<string[]>(),
    // Same order as artistMbids
    artistNames: text("artist_names", { mode: "json" }).$type<string[]>(),
    recordingMbid: text("recording_mbid"),
    releaseGroupMbid: text("release_group_mbid"),
    lookedUpAt: integer("looked_up_at", { mode: "timestamp_ms" }).notNull(),
  },
  table => [
    primaryKey({
      columns: [table.listenerId, table.artistName, table.trackName],
    }),
  ],
);

/** Catalog Items suggested to a Listener, one per Artist's MusicBrainz ID so Reasons from several Seeds merge */
export const recommendations = sqliteTable(
  "recommendations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    listenerId: text("listener_id")
      .notNull()
      .references(() => listeners.id, { onDelete: "cascade" }),
    mbid: text("mbid").notNull(),
    // The Source's name for the Artist, from MusicBrainz. Never Spotify's
    name: text("name").notNull(),
    // Null when the Artist is Not on Spotify
    spotifyId: text("spotify_id"),
    triage: text("triage", {
      enum: ["untriaged", "kept", "dismissed", "snoozed"],
    })
      .notNull()
      .default("untriaged"),
    // A Kept Artist Spotify hasn't followed yet can be retried
    sentToSpotify: integer("sent_to_spotify", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  table => [
    unique("recommendations_listener_mbid_unique").on(
      table.listenerId,
      table.mbid,
    ),
  ],
);

/** Why a Source suggested a Recommendation, e.g. ListenBrainz: similar to Big Thief */
export const reasons = sqliteTable(
  "reasons",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    recommendationId: integer("recommendation_id")
      .notNull()
      .references(() => recommendations.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["listenbrainz"] }).notNull(),
    seedMbid: text("seed_mbid").notNull(),
    seedName: text("seed_name").notNull(),
    addedAt: integer("added_at", { mode: "timestamp_ms" }).notNull(),
  },
  table => [
    unique("reasons_recommendation_source_seed_unique").on(
      table.recommendationId,
      table.source,
      table.seedMbid,
    ),
  ],
);
