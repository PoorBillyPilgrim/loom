import { setupNetwork } from "@msw/cloudflare";

export const network = setupNetwork();

// Tests must never reach Spotify or ListenBrainz. Spotify's dev-mode quota is shared, and ListenBrainz rate-limits every client.
network.configure({ onUnhandledFrame: "error" });
