/** How often the open board reads GET /api/data. Each read is one Blob get per bot plus usage. */
export const BOARD_POLL_MS = 80_000;
/** While a refresh is waiting on a new revision. Four times the old 5 second loop. */
export const BOARD_WAITING_POLL_MS = 20_000;
/** Chat thread with no unanswered user message. Four times the old 10 second loop. */
export const CHAT_POLL_MS = 40_000;
/** Chat thread whose latest message is still from the person, so a reply should show up soon. */
export const CHAT_AWAIT_POLL_MS = 10_000;

export function boardPollMs(waitingForRefresh: boolean): number {
  return waitingForRefresh ? BOARD_WAITING_POLL_MS : BOARD_POLL_MS;
}

export function awaitingChatReply(messages: { role: string }[]): boolean {
  const last = messages[messages.length - 1];
  return last?.role === "user";
}

export function chatPollMs(awaitingReply: boolean): number {
  return awaitingReply ? CHAT_AWAIT_POLL_MS : CHAT_POLL_MS;
}
