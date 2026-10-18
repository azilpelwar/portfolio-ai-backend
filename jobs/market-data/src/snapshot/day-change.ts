export interface DayChangeInput {
  shares: number;
  close: number;
  prevClose: number | null;
  priceDate: string;
  marketLastDate: string;
}

export interface DayChange {
  dayChange: number;
  dayChangePercent: number;
}

export function dayChange(input: DayChangeInput): DayChange {
  const tradedToday = input.priceDate === input.marketLastDate;
  if (!tradedToday || input.prevClose == null) {
    return { dayChange: 0, dayChangePercent: 0 };
  }
  const change = input.shares * (input.close - input.prevClose);
  if (input.prevClose <= 0) {
    return { dayChange: change, dayChangePercent: 0 };
  }
  return {
    dayChange: change,
    dayChangePercent: ((input.close - input.prevClose) / input.prevClose) * 100,
  };
}
