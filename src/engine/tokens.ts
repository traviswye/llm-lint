export const CHARS_PER_TOKEN = 3.5;

export type TokenEstimate = {
  tokens: number;
  chars: number;
  method: 'chars/3.5';
  confidenceBandPct: number;
};

export type TokenUtil = {
  estimate: (s: string) => TokenEstimate;
  estimateCount: (s: string) => number;
};

export const defaultTokenUtil: TokenUtil = {
  estimate(s) {
    return {
      tokens: Math.ceil(s.length / CHARS_PER_TOKEN),
      chars: s.length,
      method: 'chars/3.5',
      confidenceBandPct: 20,
    };
  },
  estimateCount(s) {
    return Math.ceil(s.length / CHARS_PER_TOKEN);
  },
};
