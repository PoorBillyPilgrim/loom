import { createFileRoute } from "@tanstack/react-router";
import { ChatPage } from "@/ui/Chat";

export const Route = createFileRoute("/_signedIn/chat")({
  component: ChatPage,
});
