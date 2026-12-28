import type { QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import {
  HeadContent,
  Scripts,
  createRootRouteWithContext,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { ColorSchemeScript, mantineHtmlProps } from "@mantine/core";
import { LoomProvider } from "@/ui/LoomProvider";
import mantineCoreStyles from "@mantine/core/styles.css?url";
import ptSans400 from "@fontsource/pt-sans/400.css?url";
import ptSans700 from "@fontsource/pt-sans/700.css?url";
import ptSerif400 from "@fontsource/pt-serif/400.css?url";
import ptSerif400Italic from "@fontsource/pt-serif/400-italic.css?url";
import ptSerif700 from "@fontsource/pt-serif/700.css?url";

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
}>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Loom" },
    ],
    links: [
      mantineCoreStyles,
      ptSans400,
      ptSans700,
      ptSerif400,
      ptSerif400Italic,
      ptSerif700,
    ].map(href => ({ rel: "stylesheet", href })),
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript forceColorScheme="dark" />
        <HeadContent />
      </head>
      <body>
        <LoomProvider>{children}</LoomProvider>
        <TanStackDevtools
          config={{ position: "bottom-right" }}
          plugins={[
            {
              name: "Tanstack Router",
              render: <TanStackRouterDevtoolsPanel />,
            },
            {
              name: "TanStack Query",
              render: <ReactQueryDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  );
}
