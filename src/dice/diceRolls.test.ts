import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCampaignRoomCode } from "./campaign-dice-protocol";
import type { CampaignRoomEvents } from "./campaignRoom";
import { createRoll, createStorage } from "./testHelpers";

const CONFIG_KEY = "forgesteel-warehouse-bridge/warehouse-config";

type FakeRoom = { code: string; events: CampaignRoomEvents; sent: [string, unknown][]; left: boolean };

const fake = vi.hoisted(() => ({
  role: "GM" as "GM" | "PLAYER",
  metadata: {} as Record<string, unknown>,
  onMetadataChange: (_: Record<string, unknown>) => {},
  onPlayerChange: (_: { role: "GM" | "PLAYER" }) => {},
  broadcast: vi.fn(async (..._: unknown[]) => undefined),
  rooms: [] as FakeRoom[],
}));

vi.mock("@owlbear-rodeo/sdk", () => ({
  default: {
    player: {
      getRole: async () => fake.role,
      onChange: (callback: typeof fake.onPlayerChange) => {
        fake.onPlayerChange = callback;
      },
    },
    room: {
      getMetadata: async () => fake.metadata,
      onMetadataChange: (callback: typeof fake.onMetadataChange) => {
        fake.onMetadataChange = callback;
      },
    },
    broadcast: { sendMessage: fake.broadcast },
  },
}));

vi.mock("./campaignRoom", () => ({
  isRelayConnected: () => true,
  joinCampaignRoom: (code: string, events: CampaignRoomEvents) => {
    const room: FakeRoom = { code, events, sent: [], left: false };
    fake.rooms.push(room);
    return {
      send: (text: string, to: unknown) => room.sent.push([JSON.parse(text), to]),
      leave: () => {
        room.left = true;
      },
    };
  },
}));

const openRooms = () => fake.rooms.filter((room) => !room.left);
const setKey = (apiToken: string) =>
  localStorage.setItem(CONFIG_KEY, JSON.stringify({ host: "https://example.test", apiToken }));
/** The room code is worked out in the background, so let that finish. */
const realSetTimeout = setTimeout;
const settle = () => new Promise<void>((resolve) => void realSetTimeout(resolve, 50));
const hello = (clientId: string, extra = {}) =>
  JSON.stringify({ v: 1, type: "hello", client: "app", clientId, ...extra });

async function start() {
  const { startDiceRolls } = await import("./diceRolls");
  startDiceRolls();
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  fake.role = "GM";
  fake.metadata = {};
  fake.rooms = [];
  fake.broadcast.mockClear();
  vi.stubGlobal("localStorage", createStorage());
  vi.stubGlobal("sessionStorage", createStorage());
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      postMessage() {}
      close() {}
    }
  );
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("who joins", () => {
  it("joins as the GM, with the key's room code", async () => {
    setKey(" example-campaign-key ");
    await start();
    expect(openRooms().map((room) => room.code)).toEqual([
      await getCampaignRoomCode("example-campaign-key"),
    ]);
  });

  it("doesn't join as a player", async () => {
    fake.role = "PLAYER";
    setKey("a");
    await start();
    expect(fake.rooms).toHaveLength(0);
  });

  it("doesn't join without a key", async () => {
    await start();
    setKey("  ");
    window.dispatchEvent(new Event("storage"));
    await settle();
    expect(fake.rooms).toHaveLength(0);
  });

  it("follows the player's role", async () => {
    setKey("a");
    await start();
    fake.onPlayerChange({ role: "PLAYER" });
    expect(openRooms()).toHaveLength(0);
    fake.onPlayerChange({ role: "GM" });
    await settle();
    expect(openRooms()).toHaveLength(1);
  });

  it("moves to the new room when the key changes, and leaves when it's removed", async () => {
    setKey("a");
    await start();
    const [first] = fake.rooms;
    setKey("b");
    window.dispatchEvent(new Event("storage"));
    await settle();
    expect(openRooms().map((room) => room.code)).toEqual([await getCampaignRoomCode("b")]);

    first.events.onMessage(JSON.stringify(createRoll()), "p");
    localStorage.clear();
    window.dispatchEvent(new Event("storage"));
    expect(openRooms()).toHaveLength(0);
  });

  it("stays in the room when something else changes", async () => {
    setKey("a");
    await start();
    fake.onPlayerChange({ role: "GM" });
    window.dispatchEvent(new Event("storage"));
    await settle();
    expect(fake.rooms).toHaveLength(1);
  });
});

describe("the GM's setting", () => {
  const OFF = { "io.github.rickytan01.forgesteel-bridge/diceRollsEnabled": false };

  it("never joins while it's off, until it's turned on", async () => {
    fake.metadata = OFF;
    setKey("a");
    await start();
    window.dispatchEvent(new Event("storage"));
    await settle();
    expect(fake.rooms).toHaveLength(0);

    fake.onMetadataChange({});
    await settle();
    expect(openRooms()).toHaveLength(1);
  });

  it("leaves and stays out when it's turned off", async () => {
    setKey("a");
    await start();
    fake.onMetadataChange(OFF);
    vi.advanceTimersByTime(10 * 60_000);
    await settle();
    expect(fake.rooms).toHaveLength(1);
    expect(openRooms()).toHaveLength(0);
  });

  it("stays connected when other room metadata changes", async () => {
    setKey("a");
    await start();
    fake.onMetadataChange({ "io.github.rickytan01.forgesteel-bridge/last-synced-at": "x" });
    await settle();
    expect(fake.rooms).toHaveLength(1);
    expect(openRooms()).toHaveLength(1);
  });
});

describe("messages", () => {
  async function startInRoom() {
    setKey("a");
    await start();
    return fake.rooms[0];
  }

  it("passes a valid roll on to everyone", async () => {
    const room = await startInRoom();
    const roll = createRoll();
    room.events.onMessage(JSON.stringify(roll), "p");
    const { type: _, ...expected } = roll;
    expect(fake.broadcast.mock.calls).toEqual([
      ["io.github.rickytan01.forgesteel-bridge/dice-roll", expected, { destination: "ALL" }],
    ]);
  });

  it("ignores anything that isn't valid", async () => {
    const room = await startInRoom();
    const bad = [
      "not json",
      "null",
      JSON.stringify({ ...createRoll(), v: 2 }),
      JSON.stringify(createRoll({ total: 99 })),
      JSON.stringify(createRoll({ dice: [] })),
      JSON.stringify({ v: 1, type: "other" }),
    ];
    for (const text of bad) room.events.onMessage(text, "p");
    expect(fake.broadcast).not.toHaveBeenCalled();
  });

  it("greets as a bridge, answers a check, and never sends rolls", async () => {
    const room = await startInRoom();
    room.events.onJoin("p");
    room.events.onMessage(hello("one", { reply: true }), "p");
    room.events.onMessage(JSON.stringify(createRoll()), "p");
    expect(room.sent).toHaveLength(2);
    for (const [message, to] of room.sent) {
      expect(message).toMatchObject({ v: 1, type: "hello", client: "bridge" });
      expect(message).not.toHaveProperty("reply");
      expect(to).toBe("p");
    }
  });
});

describe("reconnecting", () => {
  it("starts again when nobody has been there for a while, also in the background", async () => {
    setKey("a");
    await start();
    Object.assign(document, { visibilityState: "hidden" });
    vi.advanceTimersByTime(45_000);
    expect(fake.rooms).toHaveLength(2);
    expect(openRooms()).toHaveLength(1);
  });

  it("stays when someone is there", async () => {
    setKey("a");
    await start();
    fake.rooms[0].events.onMessage(hello("one"), "p");
    vi.advanceTimersByTime(10 * 60_000);
    expect(fake.rooms).toHaveLength(1);
  });

  it("checks the connection on waking, and starts again if nobody answers", async () => {
    setKey("a");
    await start();
    const [room] = fake.rooms;
    room.events.onMessage(hello("one"), "p");
    vi.advanceTimersByTime(10_000);

    window.dispatchEvent(new Event("online"));
    expect(room.sent[room.sent.length - 1]).toEqual([expect.objectContaining({ reply: true }), ["p"]]);
    vi.advanceTimersByTime(1_000);
    room.events.onMessage(hello("one"), "p");
    vi.advanceTimersByTime(5_000);
    expect(fake.rooms).toHaveLength(1);

    window.dispatchEvent(new Event("online"));
    vi.advanceTimersByTime(5_000);
    expect(fake.rooms).toHaveLength(2);
    expect(room.left).toBe(true);
  });

  it("doesn't log the key or the room code", async () => {
    const warn = vi.mocked(console.warn);
    setKey("secret-key");
    await start();
    fake.rooms[0].events.onError("join-failed");
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("join-failed");
    expect(logged).not.toContain("secret-key");
    expect(logged).not.toContain(await getCampaignRoomCode("secret-key"));
  });
});
