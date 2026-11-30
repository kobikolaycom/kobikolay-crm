// This build-time switch is shared by server routes and client navigation.
export const messagingEnabled = process.env.NEXT_PUBLIC_CRM_MESSAGING_ENABLED === "true";

export function requireMessagingEnabled() {
  if (!messagingEnabled) throw new Error("Mesajlaşma geçici olarak kapalı.");
}
