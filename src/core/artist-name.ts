import { tidy } from "@/core/tidy";

/** An Artist's name tidied for matching across services, with "&" and "+" read as "and", e.g. "Florence + the Machine" -> "florenceandthemachine" */
export function artistNameKey(name: string): string {
  return tidy(name.replace(/[&+]/g, " and "));
}
