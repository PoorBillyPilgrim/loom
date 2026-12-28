import { describe, expect, it } from "vitest";
import { artistNameKey } from "@/core/artist-name";

describe("Artist names", () => {
  it("drop accents, case, punctuation and spaces, and read + as and", () => {
    expect(artistNameKey("Florence + the Machine")).toBe(
      "florenceandthemachine",
    );
    expect(artistNameKey("Sigur Rós")).toBe("sigurros");
  });

  it.each([
    ["Sigur Rós", "sigur ros"],
    ["Sigur Rós", "SIGUR RÓS"],
    ["Mø", "MO"],
    ["Florence + the Machine", "Florence and the Machine"],
    ["Florence+the Machine", "Florence and the Machine"],
    ["Florence & The Machine", "Florence and the Machine"],
    ["Belle & Sebastian", "Belle and Sebastian"],
    ["alt-J", "Alt J"],
    ["Godspeed You! Black Emperor", "Godspeed You Black Emperor"],
    ["  Big   Thief ", "Big Thief"],
  ])("match %j and %j", (a, b) => {
    expect(artistNameKey(a)).toBe(artistNameKey(b));
  });

  it.each([
    ["Big Thief", "Big Thief Tribute"],
    // + is "and", not nothing
    ["Florence + the Machine", "Florence the Machine"],
    ["Belle & Sebastian", "Belle Sebastian"],
  ])("tell %j from %j", (a, b) => {
    expect(artistNameKey(a)).not.toBe(artistNameKey(b));
  });
});
