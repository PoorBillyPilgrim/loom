import { describe, expect, it } from "vitest";
import { splitCredit } from "@/listenbrainz/artist-names";

const artist = (name: string, joinPhrase = "") => ({ name, joinPhrase });

describe("splitCredit", () => {
  it("keeps the MusicBrainz names when they spell the credit", () => {
    expect(
      splitCredit("Queen & David Bowie", [
        artist("Queen", " & "),
        artist("David Bowie"),
      ]),
    ).toEqual(["Queen", "David Bowie"]);
  });

  it("cuts the credit at each join phrase when it's spelled differently", () => {
    expect(
      splitCredit("Queen & Bowie", [
        artist("Queen", " & "),
        artist("David Bowie"),
      ]),
    ).toEqual(["Queen", "Bowie"]);
  });

  it("takes a lone Artist's credit whole", () => {
    expect(splitCredit("Bowie", [artist("David Bowie")])).toEqual(["Bowie"]);
  });

  it("cuts at each join phrase in turn, e.g. ', ' then ' & '", () => {
    expect(
      splitCredit("Lowtide, Pale Harbour & Mira", [
        artist("Low Tide", ", "),
        artist("Pale Harbor", " & "),
        artist("Mira Sol"),
      ]),
    ).toEqual(["Lowtide", "Pale Harbour", "Mira"]);
  });

  it("cuts a join phrase that repeats when only one cut fits", () => {
    expect(
      splitCredit("Lowtide & Pale Harbour & Mira", [
        artist("Low Tide", " & "),
        artist("Pale Harbor", " & "),
        artist("Mira Sol"),
      ]),
    ).toEqual(["Lowtide", "Pale Harbour", "Mira"]);
  });

  it("keeps a join phrase after the last Artist out of their name", () => {
    expect(
      splitCredit("Bowie (live)", [artist("David Bowie", " (live)")]),
    ).toEqual(["Bowie"]);
  });

  // A wrong cut would put names against the wrong MBIDs
  it.each([
    [
      "a name holding its join phrase",
      "Earth Wind & Fire & Mira",
      [artist("Earth, Wind & Fire", " & "), artist("Mira Sol")],
    ],
    [
      "a join phrase missing from the credit",
      "Queen and Bowie",
      [artist("Queen", " & "), artist("David Bowie")],
    ],
    [
      "an empty join phrase between Artists",
      "QueenBowie",
      [artist("Queen"), artist("David Bowie")],
    ],
    [
      "a cut that leaves a name empty",
      " & Bowie",
      [artist("Queen", " & "), artist("David Bowie")],
    ],
    [
      "a last join phrase the credit doesn't end with",
      "Bowie",
      [artist("David Bowie", " (live)")],
    ],
  ])("keeps the MusicBrainz names for %s", (_, credit, artists) => {
    expect(splitCredit(credit, artists)).toEqual(
      artists.map(({ name }) => name),
    );
  });
});
