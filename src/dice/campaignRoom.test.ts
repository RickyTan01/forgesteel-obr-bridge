import { expect, it, vi } from "vitest";
import { CAMPAIGN_DICE_APP_ID, CAMPAIGN_DICE_RELAYS } from "./campaign-dice-protocol";
import { joinCampaignRoom } from "./campaignRoom";

const { joinRoom } = vi.hoisted(() => ({ joinRoom: vi.fn() }));
vi.mock("trystero", () => ({
  joinRoom,
  clearUserIdentity: async () => undefined,
  getRelaySockets: () => ({}),
}));

it("joins through the same relays as Forge Steel", () => {
  joinRoom.mockReturnValue({
    makeAction: () => ({ onMessage: () => undefined }),
    onError: () => undefined,
    onPeerJoin: () => undefined,
    onPeerLeave: () => undefined,
  });
  const ignore = () => undefined;
  joinCampaignRoom("made-up-code", {
    onJoin: ignore,
    onLeave: ignore,
    onMessage: ignore,
    onError: ignore,
  });

  expect(CAMPAIGN_DICE_RELAYS).toHaveLength(5);
  expect(joinRoom.mock.calls).toEqual([
    [
      {
        appId: CAMPAIGN_DICE_APP_ID,
        password: "made-up-code",
        relayConfig: { urls: CAMPAIGN_DICE_RELAYS },
      },
      "made-up-code",
    ],
  ]);
});
