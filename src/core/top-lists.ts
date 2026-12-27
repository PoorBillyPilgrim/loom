import type { LoomContext } from "@/core/context";
import { rangeBounds, type Range } from "@/core/range";
import { tidy } from "@/core/tidy";
import type { TimeZone } from "@/core/time-zone";

// artist is null for top Artists. key is the MBID, or "name:" and the tidied name, e.g. "name:paleharbor/lowtidehymns"
export type TopRow = {
  key: string;
  name: string;
  artist: string | null;
  listens: number;
  mbid: string | null;
};

export type TopLists = {
  artists: TopRow[];
  albums: TopRow[];
  tracks: TopRow[];
};

const ROWS = 10;

/** Listens of one MBID, or of one name without an MBID, under the names they carry */
type Tally = {
  mbid: string | null;
  // null for an Artist on a shared credit without stored names
  name: string | null;
  // The combined credit, e.g. "Queen & David Bowie"
  fallbackName: string;
  // Tidied names this Tally gives its group, for joining name-only groups
  keys: string[];
  artist: string | null;
  listens: number;
  lastAt: number;
};

type ArtistRow = {
  mbid: string | null;
  stored_name: string | null;
  credit: string;
  single_artist: number;
  listens: number;
  last_at: number;
};

type NamedRow = {
  mbid: string | null;
  name: string;
  credit: string;
  listens: number;
  last_at: number;
};

// ?1 Listener, ?2 start, ?3 end, both null for all time
const IN_RANGE = `p.listener_id = ?1 AND p.kind = 'listen'
  AND (?2 IS NULL OR p.listened_at >= ?2)
  AND (?3 IS NULL OR p.listened_at <= ?3)`;

// One row per credited Artist. Stored names count only when there's one per MBID
const ARTISTS = `
  SELECT
    j.value AS mbid,
    CASE
      WHEN json_array_length(p.artist_names) = json_array_length(p.artist_mbids)
      THEN json_extract(p.artist_names, '$[' || j.key || ']')
    END AS stored_name,
    p.artist_name AS credit,
    json_array_length(p.artist_mbids) = 1 AS single_artist,
    count(*) AS listens,
    max(p.listened_at) AS last_at
  FROM plays p, json_each(p.artist_mbids) j
  WHERE ${IN_RANGE}
  GROUP BY 1, 2, 3, 4
  UNION ALL
  SELECT NULL, NULL, p.artist_name, 1, count(*), max(p.listened_at)
  FROM plays p
  WHERE ${IN_RANGE}
    AND (p.artist_mbids IS NULL OR json_array_length(p.artist_mbids) = 0)
  GROUP BY p.artist_name`;

// Listens without an album name are left out of top Albums
const ALBUMS = `
  SELECT
    p.release_group_mbid AS mbid, p.album_name AS name, p.artist_name AS credit,
    count(*) AS listens, max(p.listened_at) AS last_at
  FROM plays p
  WHERE ${IN_RANGE} AND trim(coalesce(p.album_name, '')) <> ''
  GROUP BY 1, 2, 3`;

const TRACKS = `
  SELECT
    p.recording_mbid AS mbid, p.track_name AS name, p.artist_name AS credit,
    count(*) AS listens, max(p.listened_at) AS last_at
  FROM plays p
  WHERE ${IN_RANGE}
  GROUP BY 1, 2, 3`;

function artistTally(row: ArtistRow): Tally {
  const name = row.mbid
    ? (row.stored_name ?? (row.single_artist ? row.credit : null))
    : row.credit;
  return {
    mbid: row.mbid,
    name,
    fallbackName: row.credit,
    keys: name === null ? [] : [tidy(name)],
    artist: null,
    listens: row.listens,
    lastAt: row.last_at,
  };
}

// Albums and Tracks are told apart by artist too, e.g. two "Greatest Hits"
function namedTally(row: NamedRow): Tally {
  return {
    mbid: row.mbid,
    name: row.name,
    fallbackName: row.name,
    keys: [`${tidy(row.credit)}/${tidy(row.name)}`],
    artist: row.credit,
    listens: row.listens,
    lastAt: row.last_at,
  };
}

const latest = (tallies: Tally[]) =>
  tallies.reduce((a, b) => (b.lastAt > a.lastAt ? b : a));

function toRow(key: string, tallies: Tally[]) {
  const named = tallies.filter(tally => tally.name !== null);
  const shown = latest(named.length > 0 ? named : tallies);
  return {
    key,
    name: shown.name ?? shown.fallbackName,
    artist: shown.artist,
    mbid: tallies.find(tally => tally.mbid)?.mbid ?? null,
    listens: tallies.reduce((sum, tally) => sum + tally.listens, 0),
    lastAt: latest(tallies).lastAt,
  };
}

/** Groups by MBID, then by tidied name, joining a name-only group to the one MBID group with its name */
function rank(tallies: Tally[], count: number): TopRow[] {
  const byMbid = new Map<string, Tally[]>();
  const byName = new Map<string, Tally[]>();
  for (const tally of tallies) {
    const [groups, key] = tally.mbid
      ? [byMbid, tally.mbid]
      : [byName, tally.keys[0]];
    groups.set(key, [...(groups.get(key) ?? []), tally]);
  }

  // Which MBID groups carry each tidied name, e.g. two bands called Nirvana
  const mbidsWithName = new Map<string, Set<string>>();
  for (const [mbid, group] of byMbid) {
    for (const key of group.flatMap(tally => tally.keys)) {
      mbidsWithName.set(key, (mbidsWithName.get(key) ?? new Set()).add(mbid));
    }
  }

  const nameOnly: [string, Tally[]][] = [];
  for (const [name, group] of byName) {
    const mbids = [...(mbidsWithName.get(name) ?? [])];
    if (mbids.length === 1) byMbid.get(mbids[0])?.push(...group);
    else nameOnly.push([`name:${name}`, group]);
  }

  return [...byMbid, ...nameOnly]
    .map(([key, group]) => toRow(key, group))
    .sort(
      (a, b) =>
        b.listens - a.listens ||
        b.lastAt - a.lastAt ||
        compare(a.name, b.name) ||
        compare(a.key, b.key),
    )
    .slice(0, count)
    .map(({ lastAt: _, ...row }) => row);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const LISTS = {
  artists: { sql: ARTISTS, tally: artistTally },
  albums: { sql: ALBUMS, tally: namedTally },
  tracks: { sql: TRACKS, tally: namedTally },
} satisfies Record<keyof TopLists, unknown>;

/** The Listener's top Artists, Albums or Tracks over a Range, up to count (ADR 0007) */
export async function topList(
  ctx: LoomContext,
  list: keyof TopLists,
  range: Range,
  timeZone: TimeZone,
  count: number,
): Promise<TopRow[]> {
  const bounds = rangeBounds(range, timeZone, ctx.now);
  const { sql, tally } = LISTS[list];
  const { results } = await ctx.env.DB.prepare(sql)
    .bind(
      ctx.listenerId,
      bounds?.start.getTime() ?? null,
      bounds?.end.getTime() ?? null,
    )
    .all<ArtistRow & NamedRow>();
  return rank(results.map(tally), count);
}

/** The Listener's top 10 Artists, Albums and Tracks, as the Listening page shows them */
export async function topLists(
  ctx: LoomContext,
  range: Range,
  timeZone: TimeZone,
): Promise<TopLists> {
  const [artists, albums, tracks] = await Promise.all([
    topList(ctx, "artists", range, timeZone, ROWS),
    topList(ctx, "albums", range, timeZone, ROWS),
    topList(ctx, "tracks", range, timeZone, ROWS),
  ]);
  return { artists, albums, tracks };
}
