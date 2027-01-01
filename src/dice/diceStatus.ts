import { getPluginId } from "../getPluginId";

/**
 * What the panel says about dice rolls. Never put the Warehouse key or the
 * room code in here.
 */
export type DiceStatus = {
  state: "off" | "no-key" | "connecting" | "connected";
  /** How many Forge Steel windows are connected */
  windows: number;
  lastRollAt: number | null;
  error: string | null;
};

const TAB_KEY = "forgesteel-warehouse-bridge/tab-id";

/**
 * The background page and the panel are separate pages with no shared
 * memory, but pages in the same tab share sessionStorage. That keeps two
 * Owlbear tabs from showing each other's status.
 */
function getTabId(): string {
  try {
    const saved = sessionStorage.getItem(TAB_KEY);
    if (saved) return saved;
    const id = crypto.randomUUID();
    sessionStorage.setItem(TAB_KEY, id);
    return id;
  } catch {
    return "shared";
  }
}

function openChannel(): BroadcastChannel {
  return new BroadcastChannel(`${getPluginId("dice-status")}/${getTabId()}`);
}

/** For the background page: tells the panel each new status, and the latest when it opens. */
export function publishDiceStatus(getStatus: () => DiceStatus | null): () => void {
  const channel = openChannel();
  const publish = () => channel.postMessage({ type: "status", status: getStatus() });
  channel.onmessage = (event) => {
    if (event.data?.type === "request") publish();
  };
  return publish;
}

/** For the panel. */
export function watchDiceStatus(onStatus: (status: DiceStatus | null) => void): () => void {
  const channel = openChannel();
  channel.onmessage = (event) => {
    if (event.data?.type === "status") onStatus(event.data.status);
  };
  channel.postMessage({ type: "request" });
  return () => channel.close();
}

function formatAgo(ms: number): string {
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return plural(seconds, "second");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return plural(minutes, "minute");
  return plural(Math.floor(minutes / 60), "hour");
}

export function formatDiceStatus(status: DiceStatus | null, now: number): string {
  if (status?.state === "off") return "Dice rolls: off";
  if (status?.state === "no-key") return "Dice rolls: no Warehouse key set";

  const parts: string[] = [];
  if (status?.state === "connected") {
    const { windows } = status;
    parts.push("connected");
    parts.push(`${windows || "no"} Forge Steel window${windows === 1 ? "" : "s"} online`);
  } else if (!status?.error) {
    parts.push("connecting…");
  }
  if (status?.error) parts.push(`error: ${status.error}`);
  if (status?.lastRollAt) parts.push(`last roll ${formatAgo(now - status.lastRollAt)}`);
  return `Dice rolls: ${parts.join(", ")}`;
}
