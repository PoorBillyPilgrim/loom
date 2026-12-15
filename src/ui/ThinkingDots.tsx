import { Text } from "@mantine/core";
import classes from "./ThinkingDots.module.css";

export function ThinkingDots() {
  return (
    // Seen only. The Conversation page announces "Thinking…" to screen readers
    <Text c="dimmed" aria-hidden>
      Thinking
      <span className={`${classes.dot} ${classes.first}`}>.</span>
      <span className={`${classes.dot} ${classes.second}`}>.</span>
      <span className={`${classes.dot} ${classes.third}`}>.</span>
    </Text>
  );
}
