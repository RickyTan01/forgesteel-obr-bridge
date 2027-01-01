import { describe, expect, it, vi } from "vitest";
import { getCampaignRoomCode } from "./campaign-dice-protocol";
import { createRollRelay, OwlbearRoll, toOwlbearRoll } from "./rollRelay";
import { createRoll, createStorage } from "./testHelpers";

function setup(storage = createStorage()) {
  const sent: OwlbearRoll[] = [];
  const relay = createRollRelay(async (roll) => void sent.push(roll), storage);
  return { sent, relay, storage };
}

describe("getCampaignRoomCode", () => {
  const CODE = "f6e07d6bbcec1bf431805f29940b78bf1835f41f04be81733c98e4f77e818e6b";

  it("matches the made-up key in the protocol document", async () => {
    expect(await getCampaignRoomCode("example-campaign-key")).toBe(CODE);
    expect(await getCampaignRoomCode("  example-campaign-key \n")).toBe(CODE);
  });
});

describe("toOwlbearRoll", () => {
  it("has only the listed fields", () => {
    const roll = { ...createRoll(), secret: "x" };
    roll.dice = roll.dice.map((die) => ({ ...die, secret: "x" }));
    const { type: _, ...expected } = createRoll();
    expect(toOwlbearRoll(roll)).toStrictEqual(expected);
    expect(Object.keys(toOwlbearRoll(roll))).toEqual([
      "v",
      "rollId",
      "revision",
      "heroId",
      "heroName",
      "kind",
      "label",
      "dice",
      "modifier",
      "total",
      "tier",
      "critical",
      "outcome",
      "rerolled",
    ]);
  });
});

describe("createRollRelay", () => {
  it("passes a roll on once", () => {
    const { relay, sent } = setup();
    expect(relay(createRoll())).toBe(true);
    expect(relay(createRoll())).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it("passes on a new revision but not an older one", () => {
    const { relay, sent } = setup();
    relay(createRoll());
    relay(createRoll({ revision: 2, modifier: 0, total: 15, tier: 2 }));
    relay(createRoll({ revision: 1 }));
    expect(sent.map((roll) => roll.revision)).toEqual([0, 2]);
  });

  it("passes on a roll that first arrives with a later revision", () => {
    const { relay, sent } = setup();
    relay(createRoll({ revision: 3 }));
    expect(sent).toHaveLength(1);
  });

  it("remembers rolls when the page reloads", () => {
    const { relay, storage } = setup();
    relay(createRoll());
    const reloaded = setup(storage);
    reloaded.relay(createRoll());
    reloaded.relay(createRoll({ rollId: "b4c2" }));
    expect(reloaded.sent.map((roll) => roll.rollId)).toEqual(["b4c2"]);
  });

  it("copes with unreadable and full storage", () => {
    const storage = createStorage();
    storage.setItem("forgesteel-warehouse-bridge/seen-rolls", '[null, {"rollId": 1}');
    storage.setItem = () => {
      throw new Error("full");
    };
    const { relay, sent } = setup(storage);
    relay(createRoll());
    relay(createRoll());
    expect(sent).toHaveLength(1);
  });

  it("carries on after a failed broadcast, without logging what was in it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const relay = createRollRelay(async (roll) => {
      throw new Error(`Invalid: ${JSON.stringify(roll)}`);
    }, createStorage());
    relay(createRoll());
    expect(relay(createRoll({ rollId: "b4c2" }))).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Keth|Mind Spike|b4c/);
    log.mockRestore();
  });
});
