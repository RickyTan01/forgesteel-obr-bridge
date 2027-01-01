import { CampaignRoll } from "./campaign-dice-protocol";

/** What Connected Dice receives: Forge Steel's own roll, without its `type`. */
export type OwlbearRoll = Omit<CampaignRoll, "type">;

type SeenRoll = { rollId: string; revision: number };

const STORAGE_KEY = "forgesteel-warehouse-bridge/seen-rolls";
/** Far more than can be rolled in the 20 seconds that Forge Steel re-sends. */
const MAX_SEEN = 200;

/** Every field is named, so nothing added to the protocol later leaks through. */
export function toOwlbearRoll(roll: CampaignRoll): OwlbearRoll {
  return {
    v: roll.v,
    rollId: roll.rollId,
    revision: roll.revision,
    heroId: roll.heroId,
    heroName: roll.heroName,
    kind: roll.kind,
    label: roll.label,
    dice: roll.dice.map(({ sides, value }) => ({ sides, value })),
    modifier: roll.modifier,
    total: roll.total,
    tier: roll.tier,
    critical: roll.critical,
    outcome: roll.outcome,
    rerolled: roll.rerolled,
  };
}

function readSeen(storage: Storage): SeenRoll[] {
  try {
    const saved: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter(
      (s): s is SeenRoll => typeof s?.rollId === "string" && typeof s?.revision === "number"
    );
  } catch {
    return [];
  }
}

/**
 * Passes each roll on once. Forge Steel re-sends its latest rolls to anyone
 * who connects, so what has been passed on is kept in sessionStorage:
 * without that, refreshing Owlbear would show those rolls again.
 *
 * Returns a function that says whether the roll was passed on.
 */
export function createRollRelay(
  send: (roll: OwlbearRoll) => Promise<void>,
  storage: Storage
): (roll: CampaignRoll) => boolean {
  let seen = readSeen(storage);

  return (roll) => {
    const last = seen.find((s) => s.rollId === roll.rollId);
    if (last && last.revision >= roll.revision) return false;

    seen = [
      ...seen.filter((s) => s !== last),
      { rollId: roll.rollId, revision: roll.revision },
    ].slice(-MAX_SEEN);
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(seen));
    } catch {
      // Still remembered until the page reloads
    }

    send(toOwlbearRoll(roll)).catch(() => {
      // The error itself isn't logged, as it can quote the message
      console.error("[FS Bridge] Couldn't pass a dice roll on to Owlbear");
    });
    return true;
  };
}
