import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "../getPluginId";
import { getWarehouseConfig } from "../warehouse/warehouseConfig";
import { getDiceRollsEnabled, readDiceRollsEnabled } from "../warehouse/syncPreferences";
import { connectToCampaign, ConnectionState } from "./campaignConnection";
import { isRelayConnected, joinCampaignRoom } from "./campaignRoom";
import { DiceStatus, publishDiceStatus } from "./diceStatus";
import { createRollRelay } from "./rollRelay";

const CHANNEL = getPluginId("dice-roll");
const RELAY_CHECK_MS = 2_000;

/** The Warehouse key, if this player should be connected to the campaign with it. */
export function getCampaignKey(role: "GM" | "PLAYER"): string | null {
  if (role !== "GM") return null;
  const apiToken: unknown = getWarehouseConfig()?.apiToken;
  return (typeof apiToken === "string" && apiToken.trim()) || null;
}

/**
 * Passes every hero roll made in Forge Steel on to everyone in this Owlbear
 * room, where the Connected Dice extension shows it, unless the GM has turned
 * that off. Runs for as long as the background page does, on its own: it
 * doesn't depend on the panel being open, a scene, linked tokens or the
 * conditions setting.
 */
export function startDiceRolls(): void {
  let role: "GM" | "PLAYER" = "PLAYER";
  // null until it's been read, so that we don't connect if it's off
  let enabled: boolean | null = null;
  let key: string | null = null;
  let disconnect: (() => void) | null = null;
  let connection: ConnectionState = { windows: 0, error: null };
  let relayConnected = false;
  let lastRollAt: number | null = null;

  const publish = publishDiceStatus((): DiceStatus | null => {
    if (role !== "GM" || enabled === null) return null;
    const connected = connection.windows > 0 || relayConnected;
    return {
      state: !enabled ? "off" : !key ? "no-key" : connected ? "connected" : "connecting",
      windows: connection.windows,
      lastRollAt,
      error: connection.error,
    };
  });

  const relay = createRollRelay(
    (roll) => OBR.broadcast.sendMessage(CHANNEL, roll, { destination: "ALL" }),
    sessionStorage
  );

  function update() {
    const nextKey = enabled ? getCampaignKey(role) : null;
    if (nextKey !== key) {
      disconnect?.();
      disconnect = null;
      key = nextKey;
      connection = { windows: 0, error: null };
      relayConnected = false;
      lastRollAt = null;
      if (key) {
        disconnect = connectToCampaign(key, {
          join: joinCampaignRoom,
          onRoll: (roll) => {
            if (relay(roll)) {
              lastRollAt = Date.now();
              publish();
            }
          },
          onChange: (state) => {
            connection = state;
            publish();
          },
        });
      }
    }
    publish();
  }

  function setRole(next: "GM" | "PLAYER") {
    role = next;
    update();
  }

  function setEnabled(next: boolean) {
    enabled = next;
    update();
  }

  // The panel saves the key from a separate page, which this event tells us about
  window.addEventListener("storage", update);
  OBR.room.onMetadataChange((metadata) => setEnabled(readDiceRollsEnabled(metadata)));
  getDiceRollsEnabled()
    .catch(() => {
      console.error("[FS Bridge] Couldn't check whether dice rolls are turned on");
      return true;
    })
    // A change that arrived in the meantime is newer
    .then((saved) => setEnabled(enabled ?? saved));
  OBR.player.onChange((player) => setRole(player.role));
  OBR.player
    .getRole()
    .then(setRole)
    .catch(() => console.error("[FS Bridge] Couldn't check whether this player is the GM"));

  setInterval(() => {
    const connected = key !== null && isRelayConnected();
    if (connected !== relayConnected) {
      relayConnected = connected;
      publish();
    }
  }, RELAY_CHECK_MS);
}
