import { generateId } from "../types/schema";

export type TabSyncScope = "library" | "history" | "settings" | "full";

export interface TabSyncMessage {
  senderId: string;
  scope: TabSyncScope;
  timestamp: number;
}

const TAB_SYNC_CHANNEL_NAME = "woundup-album-sync";

const TAB_INSTANCE_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : generateId("tab");

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(TAB_SYNC_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

/**
 * Broadcasts an IndexedDB write notification to sibling `/album` tabs so they
 * cancel stale debounced autosyncs and refresh from IndexedDB.
 */
export function broadcastTabChange(scope: TabSyncScope): void {
  const ch = getChannel();
  if (!ch) return;
  const msg: TabSyncMessage = {
    senderId: TAB_INSTANCE_ID,
    scope,
    timestamp: Date.now(),
  };
  try {
    ch.postMessage(msg);
  } catch {
    // Channel may be closed or unavailable in restricted contexts
  }
}

/**
 * Subscribes to IndexedDB mutation broadcasts from other open tabs.
 * Returns an unsubscribe callback.
 */
export function subscribeToTabChanges(
  onRemoteChange: (msg: TabSyncMessage) => void,
): () => void {
  if (typeof BroadcastChannel === "undefined") {
    return () => undefined;
  }

  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(TAB_SYNC_CHANNEL_NAME);
  } catch {
    return () => undefined;
  }

  const handler = (event: MessageEvent<unknown>) => {
    const data = event.data as Partial<TabSyncMessage> | null;
    if (
      !data ||
      typeof data !== "object" ||
      typeof data.senderId !== "string" ||
      data.senderId === TAB_INSTANCE_ID ||
      typeof data.scope !== "string"
    ) {
      return;
    }
    onRemoteChange({
      senderId: data.senderId,
      scope: data.scope as TabSyncScope,
      timestamp: typeof data.timestamp === "number" ? data.timestamp : Date.now(),
    });
  };

  channel.addEventListener("message", handler);
  return () => {
    channel.removeEventListener("message", handler);
    try {
      channel.close();
    } catch {
      // ignore close errors
    }
  };
}

/** Exposed strictly for unit tests to reset cached channel state. */
export function resetTabSyncChannelForTests(): void {
  if (sharedChannel) {
    try {
      sharedChannel.close();
    } catch {
      // ignore
    }
    sharedChannel = null;
  }
}

export function getTabInstanceId(): string {
  return TAB_INSTANCE_ID;
}
