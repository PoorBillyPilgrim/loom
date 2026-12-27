import { Table, Text, Typography } from "@mantine/core";
import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

const heading: Components["h1"] = ({ children }) => (
  <Text fw={700}>{children}</Text>
);

const COMPONENTS: Components = {
  // A heading in an answer shouldn't outrank the page's title
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
  // The model makes up URLs. Only Loom's own links should go anywhere
  a: ({ children }) => <>{children}</>,
  img: () => null,
  table: ({ children }) => (
    <Table striped tabularNums>
      {children}
    </Table>
  ),
  thead: ({ children }) => <Table.Thead>{children}</Table.Thead>,
  tbody: ({ children }) => <Table.Tbody>{children}</Table.Tbody>,
  tr: ({ children }) => <Table.Tr>{children}</Table.Tr>,
  th: ({ children }) => <Table.Th>{children}</Table.Th>,
  td: ({ children }) => <Table.Td>{children}</Table.Td>,
};

/** Loom's answer, written by the model in Markdown */
export function AnswerText({ text }: { text: string }) {
  return (
    <Typography>
      <Markdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={COMPONENTS}
      >
        {text}
      </Markdown>
    </Typography>
  );
}
