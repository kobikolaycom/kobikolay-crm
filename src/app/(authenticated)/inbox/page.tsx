import { messagingEnabled } from "@/lib/messaging";
import { redirect } from "next/navigation";
import { ConversationService } from "@/services/ConversationService";
import { InboxClient } from "./InboxClient";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  if (!messagingEnabled) redirect("/dashboard");
  const conversations = await ConversationService.getConversations();

  return (
    <InboxClient
      initialConversations={JSON.parse(JSON.stringify(conversations))}
    />
  );
}
