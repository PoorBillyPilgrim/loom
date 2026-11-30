import type { SkipToken } from "@tanstack/react-query";

type QueryFnData<TOptions extends { queryFn?: unknown }> =
  Exclude<TOptions["queryFn"], SkipToken | undefined> extends (
    ...args: never[]
  ) => infer TReturn
    ? Awaited<TReturn>
    : never;

/** The query with each call to the server counted instead of made */
export function countedQuery<TOptions extends { queryFn?: unknown }>(
  options: TOptions,
  answer: () => Promise<QueryFnData<TOptions>>,
) {
  const counter = { calls: 0 };
  return {
    counter,
    options: {
      ...options,
      queryFn: () => {
        counter.calls += 1;
        return answer();
      },
    },
  };
}

export const settle = () => new Promise(resolve => setTimeout(resolve, 10));
