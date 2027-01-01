import {
  CAMPAIGN_DICE_VERSION,
  CampaignHello,
  CampaignRoll,
  checkCampaignMessage,
  getCampaignRoomCode,
} from "./campaign-dice-protocol";
import { CampaignRoom, CampaignRoomEvents } from "./campaignRoom";

// The same timings as Forge Steel's use-campaign-link.ts

/** How often to check on the connection. */
const CHECK_MS = 5_000;
/** A check that comes this late means the device has been asleep. */
const ASLEEP_MS = 20_000;
/** How long the others have to answer before starting a fresh connection. */
const REPLY_MS = 5_000;
/** With nobody there for this long, start a fresh connection. Doubles each time, up to the maximum. */
const RESTART_MS = 30_000;
const RESTART_MAX_MS = 5 * 60_000;
/** How long an error is shown for, unless it happens again. */
const ERROR_MS = 2 * 60_000;

type Client = { client: CampaignHello["client"]; id: string };

export type ConnectionState = {
  /** How many Forge Steel windows are connected */
  windows: number;
  error: string | null;
};

type Options = {
  join: (roomCode: string, events: CampaignRoomEvents) => CampaignRoom;
  onRoll: (roll: CampaignRoll) => void;
  onChange: (state: ConnectionState) => void;
};

function getErrorText(code: string): string | null {
  switch (code) {
    case "insecure":
      return "this page needs to be on https";
    case "relay-failed":
      return "can't reach the servers that connect you to your campaign";
    case "peer-connect-failed":
      return "couldn't connect to someone in your campaign, one of your networks may not allow it";
    case "join-failed":
    case "identity-failed":
    case "handshake-failed":
      return "couldn't connect to your campaign";
  }
  return null;
}

/** Spread by up to a fifth, so that devices that dropped together don't all retry together. */
function getRestartDelay(failures: number): number {
  return Math.min(RESTART_MS * 2 ** failures, RESTART_MAX_MS) * (0.8 + Math.random() * 0.4);
}

/**
 * Stays connected to everyone in Forge Steel using the same Warehouse key,
 * until the returned function is called. Only ever sends hellos.
 *
 * Unlike Forge Steel it also reconnects while the tab is in the background,
 * as the players still need the rolls when the GM is looking elsewhere.
 */
export function connectToCampaign(key: string, { join, onRoll, onChange }: Options): () => void {
  // Stays the same when reconnecting, so this window is only counted once
  const clientId = crypto.randomUUID();
  let closed = false;
  let room: CampaignRoom | null = null;
  let roomCode: string | null = null;
  let clients = new Map<string, Client>();
  let error: string | null = null;
  let errorAt = 0;
  let failures = 0;
  let restartAfter = getRestartDelay(0);
  let startedAt = Date.now();
  let checkedAt = Date.now();
  let heardAt = 0;
  let replyTimer: ReturnType<typeof setTimeout> | undefined;

  function createHello(reply: boolean): string {
    const hello: CampaignHello = {
      v: CAMPAIGN_DICE_VERSION,
      type: "hello",
      client: "bridge",
      clientId,
      ...(reply ? { reply: true } : {}),
    };
    return JSON.stringify(hello);
  }

  function update() {
    const apps = [...clients.values()].filter((c) => c.client === "app");
    onChange({ windows: new Set(apps.map((c) => c.id)).size, error });
  }

  function reportError(code: string) {
    // Trystero's own message isn't logged, as it can have the room code in it
    console.warn(`[FS Bridge] Dice connection: ${code}`);
    const text = getErrorText(code);
    if (text) {
      error = text;
      errorAt = Date.now();
      update();
    }
  }

  function handleMessage(text: string, peerId: string) {
    let received: unknown;
    try {
      received = JSON.parse(text);
    } catch {
      return;
    }
    const message = checkCampaignMessage(received);
    if (!message) return;

    heardAt = Date.now();
    failures = 0;
    error = null;
    if (message.type === "hello") {
      clients.set(peerId, { client: message.client, id: message.clientId ?? peerId });
      if (message.reply) room?.send(createHello(false), peerId);
    }
    update();
    if (message.type === "roll") onRoll(message);
  }

  function leave() {
    clearTimeout(replyTimer);
    replyTimer = undefined;
    room?.leave();
    room = null;
    clients = new Map();
  }

  function start() {
    if (closed || !roomCode) return;
    leave();
    startedAt = Date.now();
    restartAfter = getRestartDelay(failures);
    try {
      room = join(roomCode, {
        onJoin: (peerId) => room?.send(createHello(false), peerId),
        onLeave: (peerId) => {
          if (clients.delete(peerId)) update();
        },
        onMessage: handleMessage,
        onError: reportError,
      });
    } catch {
      reportError("join-failed");
    }
    update();
  }

  /** If anyone is still there they'll answer; if not, connect again. */
  function checkStillConnected() {
    if (!room || replyTimer !== undefined) return;
    const askedAt = Date.now();
    room.send(createHello(true), [...clients.keys()]);
    replyTimer = setTimeout(() => {
      replyTimer = undefined;
      if (heardAt < askedAt) start();
    }, REPLY_MS);
  }

  /** The device has woken up, is back online or the tab is being looked at again. */
  function handleWake() {
    if (!roomCode || Date.now() - startedAt < REPLY_MS) return;
    if (clients.size > 0) {
      checkStillConnected();
    } else {
      failures = 0;
      start();
    }
  }

  const handleVisibility = () => {
    if (document.visibilityState === "visible") handleWake();
  };

  const timer = setInterval(() => {
    const now = Date.now();
    const asleep = now - checkedAt > ASLEEP_MS;
    checkedAt = now;
    if (error && now - errorAt > ERROR_MS) {
      error = null;
      update();
    }
    if (!roomCode) return;
    if (clients.size > 0) {
      if (asleep) checkStillConnected();
    } else if (now - startedAt > restartAfter) {
      failures += 1;
      start();
    }
  }, CHECK_MS);

  // Leave straight away, rather than the others having to notice
  const handlePageHide = () => {
    leave();
    update();
  };
  // The browser kept this page and is showing it again
  const handlePageShow = (event: PageTransitionEvent) => {
    if (event.persisted) start();
  };

  document.addEventListener("visibilitychange", handleVisibility);
  document.addEventListener("resume", handleWake);
  window.addEventListener("online", handleWake);
  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("pageshow", handlePageShow);

  update();
  // Browsers only have crypto.subtle on https and localhost
  if (crypto.subtle) {
    getCampaignRoomCode(key)
      .then((code) => {
        roomCode = code;
        start();
      })
      .catch(() => reportError("join-failed"));
  } else {
    reportError("insecure");
  }

  return () => {
    closed = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", handleVisibility);
    document.removeEventListener("resume", handleWake);
    window.removeEventListener("online", handleWake);
    window.removeEventListener("pagehide", handlePageHide);
    window.removeEventListener("pageshow", handlePageShow);
    leave();
  };
}
