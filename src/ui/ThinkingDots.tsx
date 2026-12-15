import { Text } from "@mantine/core";
import classes from "./ThinkingDots.module.css";

export function ThinkingDots() {
  return (
    <Text c="dimmed" role="status">
      Thinking
      <span aria-hidden>
        <span className={`${classes.dot} ${classes.first}`}>.</span>
        <span className={`${classes.dot} ${classes.second}`}>.</span>
        <span className={`${classes.dot} ${classes.third}`}>.</span>
      </span>
    </Text>
  );
}
