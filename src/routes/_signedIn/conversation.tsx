import { createFileRoute } from "@tanstack/react-router";
import { ConversationPage } from "@/ui/Conversation";

export const Route = createFileRoute("/_signedIn/conversation")({
  component: ConversationPage,
});
