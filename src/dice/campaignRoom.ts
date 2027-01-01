import { clearUserIdentity, getRelaySockets, joinRoom } from "trystero";
import { CAMPAIGN_DICE_APP_ID, CAMPAIGN_DICE_RELAYS } from "./campaign-dice-protocol";

export type CampaignRoomEvents = {
  onJoin: (peerId: string) => void;
  onLeave: (peerId: string) => void;
  onMessage: (text: string, peerId: string) => void;
  onError: (code: string) => void;
};

export type CampaignRoom = {
  send: (text: string, to: string | string[]) => void;
  leave: () => void;
};

/**
 * Joins the hidden room that Forge Steel uses for a campaign.
 *
 * The room code is as secret as the Warehouse key. Trystero's errors can
 * contain it, so only their short codes leave this file.
 */
export function joinCampaignRoom(roomCode: string, events: CampaignRoomEvents): CampaignRoom {
  // Otherwise the relays repeat the last connection's messages to the same
  // peer ID, and joining again from this page can take a minute or more.
  // The new identity is used straight away; only the tidying up is async.
  clearUserIdentity(CAMPAIGN_DICE_APP_ID).catch(() => undefined);

  // Both sides have to look for each other on the same relays, so this is
  // Forge Steel's list rather than the ones Trystero would pick
  const room = joinRoom(
    {
      appId: CAMPAIGN_DICE_APP_ID,
      password: roomCode,
      relayConfig: { urls: CAMPAIGN_DICE_RELAYS },
    },
    roomCode
  );
  const action = room.makeAction<string>("message");
  let left = false;

  room.onError((error) => !left && events.onError(error.code));
  room.onPeerJoin(({ peerId }) => !left && events.onJoin(peerId));
  room.onPeerLeave(({ peerId }) => !left && events.onLeave(peerId));
  action.onMessage((text, { peerId }) => !left && events.onMessage(text, peerId));

  return {
    send: (text, to) => {
      action.send(text, { target: to }).catch(() => !left && events.onError("send-failed"));
    },
    leave: () => {
      left = true;
      room.leave().catch(() => undefined);
    },
  };
}

/** Whether any of the servers that devices find each other through is connected. */
export function isRelayConnected(): boolean {
  return Object.values(getRelaySockets()).some((socket) => socket.readyState === WebSocket.OPEN);
}
