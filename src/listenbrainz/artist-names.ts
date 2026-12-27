export type NamedArtist = { mbid: string; name: string };

/** Each credited Artist's name, found by MBID, or null unless every one is named */
export function artistNames(
  artistMbids: string[],
  artists: NamedArtist[],
): string[] | null {
  const names = artistMbids.map(
    mbid => artists.find(artist => artist.mbid === mbid)?.name,
  );
  return names.every(name => name !== undefined) ? names : null;
}
