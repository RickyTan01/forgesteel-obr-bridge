import { describe, expect, it } from "vitest";
import { DiceStatus, formatDiceStatus } from "./diceStatus";

const NOW = 1_000_000;
const connected: DiceStatus = { state: "connected", windows: 3, lastRollAt: null, error: null };

describe("formatDiceStatus", () => {
  it.each<[DiceStatus | null, string]>([
    [null, "Dice rolls: connecting…"],
    [{ ...connected, state: "off", windows: 0, lastRollAt: NOW }, "Dice rolls: off"],
    [{ ...connected, state: "no-key", windows: 0 }, "Dice rolls: no Warehouse key set"],
    [{ ...connected, state: "connecting", windows: 0 }, "Dice rolls: connecting…"],
    [{ ...connected, windows: 0 }, "Dice rolls: connected, no Forge Steel windows online"],
    [{ ...connected, windows: 1 }, "Dice rolls: connected, 1 Forge Steel window online"],
    [
      { ...connected, lastRollAt: NOW - 20_000 },
      "Dice rolls: connected, 3 Forge Steel windows online, last roll 20 seconds ago",
    ],
    [
      { ...connected, lastRollAt: NOW - 61_000 },
      "Dice rolls: connected, 3 Forge Steel windows online, last roll 1 minute ago",
    ],
    [
      { ...connected, state: "connecting", windows: 0, error: "couldn't connect" },
      "Dice rolls: error: couldn't connect",
    ],
  ])("%j", (status, text) => {
    expect(formatDiceStatus(status, NOW)).toBe(text);
  });
});
