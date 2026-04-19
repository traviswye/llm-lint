export type ModelPricing = {
  inputPerMTok: number;
  cachedInputReadPerMTok: number;
  cacheWritePerMTok: number;
  outputPerMTok: number;
};

export type Pricing = {
  models: Record<string, ModelPricing>;
  resolve: (modelId: string) => ModelPricing;
};

const CLAUDE_PRICING: Record<string, ModelPricing> = {
  'claude-opus-4-7':   { inputPerMTok: 15.00, cachedInputReadPerMTok: 1.50,  cacheWritePerMTok: 18.75, outputPerMTok: 75.00 },
  'claude-opus-4-6':   { inputPerMTok: 15.00, cachedInputReadPerMTok: 1.50,  cacheWritePerMTok: 18.75, outputPerMTok: 75.00 },
  'claude-sonnet-4-6': { inputPerMTok: 3.00,  cachedInputReadPerMTok: 0.30,  cacheWritePerMTok: 3.75,  outputPerMTok: 15.00 },
  'claude-sonnet-4-5': { inputPerMTok: 3.00,  cachedInputReadPerMTok: 0.30,  cacheWritePerMTok: 3.75,  outputPerMTok: 15.00 },
  'claude-haiku-4-5':  { inputPerMTok: 0.80,  cachedInputReadPerMTok: 0.08,  cacheWritePerMTok: 1.00,  outputPerMTok: 4.00 },
};

const FALLBACK_SONNET: ModelPricing = CLAUDE_PRICING['claude-sonnet-4-6']!;

export const defaultPricing: Pricing = {
  models: CLAUDE_PRICING,
  resolve(modelId: string): ModelPricing {
    if (CLAUDE_PRICING[modelId]) return CLAUDE_PRICING[modelId]!;
    const prefixMatch = Object.keys(CLAUDE_PRICING).find((k) => modelId.startsWith(k));
    if (prefixMatch) return CLAUDE_PRICING[prefixMatch]!;
    if (modelId.includes('opus')) return CLAUDE_PRICING['claude-opus-4-7']!;
    if (modelId.includes('haiku')) return CLAUDE_PRICING['claude-haiku-4-5']!;
    if (modelId.includes('sonnet')) return CLAUDE_PRICING['claude-sonnet-4-6']!;
    return FALLBACK_SONNET;
  },
};
