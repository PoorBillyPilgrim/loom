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

export type CreditedArtist = { name: string; joinPhrase: string };

/** Each Artist's name as credited, cut from the whole credit at its join phrases. Their MusicBrainz names when the cut isn't clear */
export function splitCredit(
  credit: string,
  artists: CreditedArtist[],
): string[] {
  const names = artists.map(artist => artist.name);
  const spelled = artists.map(artist => artist.name + artist.joinPhrase);
  if (artists.length === 0 || spelled.join("") === credit) return names;

  const cuts = cutsOf(
    credit,
    artists.map(artist => artist.joinPhrase),
  ).filter(cut => cut.every(name => name !== ""));
  return cuts.length === 1 ? cuts[0] : names;
}

// Every way to cut the credit so each join phrase follows a name, e.g. two for "Earth, Wind & Fire & Mira"
function cutsOf(credit: string, joinPhrases: string[]): string[][] {
  const [joinPhrase, ...later] = joinPhrases;
  if (later.length === 0) {
    return credit.endsWith(joinPhrase)
      ? [[credit.slice(0, credit.length - joinPhrase.length)]]
      : [];
  }
  // An empty join phrase could fall anywhere
  if (joinPhrase === "") return [];

  const cuts: string[][] = [];
  for (
    let at = credit.indexOf(joinPhrase);
    at >= 0;
    at = credit.indexOf(joinPhrase, at + 1)
  ) {
    for (const rest of cutsOf(credit.slice(at + joinPhrase.length), later)) {
      cuts.push([credit.slice(0, at), ...rest]);
    }
  }
  return cuts;
}
