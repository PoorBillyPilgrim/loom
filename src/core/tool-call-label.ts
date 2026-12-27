import { type } from "arktype";
import { rangeArguments, TOOLS, type ToolCall } from "@/core/ask-tools";
import { rangePhrase } from "@/ui/range";

/** A tool call in plain words, the way the Listening page names its Range, e.g. "Top Artists, last 30 days" */
export function toolCallLabel(call: ToolCall): string {
  const args = rangeArguments(call.arguments);
  const tool = Object.hasOwn(TOOLS, call.name) ? TOOLS[call.name] : undefined;
  if (
    call.problem === "unknown_tool" ||
    call.problem === "invalid_arguments" ||
    args instanceof type.errors ||
    !tool
  ) {
    return `${call.name}: call failed`;
  }

  const label = `${tool.lookup}, ${rangePhrase(args.range)}`;
  return call.rows.length === 0 ? `${label}: no Listens` : label;
}
