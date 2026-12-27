// How ListenBrainz spells Latin letters that have no accent to strip, e.g. "Røs" -> "ros"
const LATIN_LETTERS: Record<string, string> = {
  ø: "o",
  æ: "ae",
  œ: "oe",
  ß: "ss",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

/**
 * A name the way ListenBrainz compares names: lowercased, without accents or punctuation, keeping "_", e.g. "Sigur Rós" -> "sigurros".
 * ListenBrainz also spells other scripts in Latin letters. Loom doesn't
 */
export function tidy(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[øæœßłđðþı]/gu, letter => LATIN_LETTERS[letter])
    .replace(/[^\p{L}\p{N}_]/gu, "");
}
