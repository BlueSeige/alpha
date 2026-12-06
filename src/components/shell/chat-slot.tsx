/** Empty container for the live-chat widget; the provider is wired in sub-project 9. */
export function ChatSlot() {
  return <div id="live-chat-slot" className="fixed bottom-5 right-5 z-40 empty:hidden" />;
}
