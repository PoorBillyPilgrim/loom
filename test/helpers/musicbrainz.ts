import { http, HttpResponse, type JsonBodyType } from "msw";
import { network } from "../network";

const SEARCH_URL = "https://musicbrainz.org/ws/2/artist";

export type MusicBrainzLog = { searches: string[] };

/**
 * MusicBrainz's artist search, answering each name with its recorded search, or with no results.
 * `answer` replaces every answer, e.g. a 503.
 */
export function musicBrainzSearch(
  searches: Record<string, JsonBodyType>,
  { answer }: { answer?: () => Response } = {},
): MusicBrainzLog {
  const log: MusicBrainzLog = { searches: [] };
  network.use(
    http.get(SEARCH_URL, ({ request }) => {
      const query = new URL(request.url).searchParams.get("query") ?? "";
      // e.g. artist:"Big Thief" -> Big Thief
      const name = query.replace(/^artist:"(.*)"$/, "$1");
      log.searches.push(name);
      if (answer) return answer();
      return HttpResponse.json(searches[name] ?? { count: 0, artists: [] });
    }),
  );
  return log;
}
