export interface BillSplit {
  perHeadLow: number;
  perHeadHigh: number;
  playersPayingLow: number;
  playersPayingHigh: number;
}

export function splitBillAmount(total: number, playerCount: number): BillSplit | null {
  if (!Number.isFinite(total) || !Number.isInteger(playerCount) || playerCount < 1) return null;
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / playerCount);
  const remainder = cents % playerCount;
  return {
    perHeadLow: base / 100,
    perHeadHigh: (base + (remainder > 0 ? 1 : 0)) / 100,
    playersPayingLow: playerCount - remainder,
    playersPayingHigh: remainder,
  };
}

export function playersPayLabel(count: number): string {
  return count === 1 ? '1 player pays' : `${count} players pay`;
}

export function splitBillNote(total: number, playerCount: number): string {
  const split = splitBillAmount(total, playerCount);
  if (!split) return '';
  if (split.playersPayingHigh === 0) {
    return `${playersPayLabel(playerCount)} ${split.perHeadLow.toFixed(2)} each`;
  }
  return `${playersPayLabel(split.playersPayingLow)} ${split.perHeadLow.toFixed(2)}, ${playersPayLabel(split.playersPayingHigh)} ${split.perHeadHigh.toFixed(2)}`;
}
