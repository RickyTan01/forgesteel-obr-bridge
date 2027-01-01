import { CampaignRoll } from "./campaign-dice-protocol";

export function createRoll(changes: Partial<CampaignRoll> = {}): CampaignRoll {
  return {
    v: 1,
    type: "roll",
    rollId: "b4c1",
    revision: 0,
    heroId: "h-keth",
    heroName: "Keth",
    kind: "power-roll",
    label: "Mind Spike",
    dice: [
      { sides: 10, value: 7 },
      { sides: 10, value: 8 },
    ],
    modifier: 2,
    total: 17,
    tier: 3,
    critical: false,
    outcome: null,
    rerolled: false,
    ...changes,
  };
}

/** An in-memory stand-in for sessionStorage and localStorage. */
export function createStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, value),
  };
}
