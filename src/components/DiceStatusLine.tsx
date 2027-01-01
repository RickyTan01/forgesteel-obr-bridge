import { useEffect, useState } from "react";
import { DiceStatus, formatDiceStatus, watchDiceStatus } from "../dice/diceStatus";

/** One line saying whether rolls made in Forge Steel are reaching Owlbear. GM only. */
export function DiceStatusLine() {
  const [status, setStatus] = useState<DiceStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => watchDiceStatus(setStatus), []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  return <div className="dice-status">{formatDiceStatus(status, now)}</div>;
}
