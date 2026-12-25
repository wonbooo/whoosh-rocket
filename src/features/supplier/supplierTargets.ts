export const RATE_TARGET = 0.9;
export const AGILITY_FAST_DAYS = 3;
export const AGILITY_SLOW_DAYS = 15;
export const PRICE_SPIKE = 0.08;
export const RATING_A = 85;
export const RATING_B = 75;

export interface ScoreWeights {
  timeliness: number;
  quality: number;
  scale: number;
  agility: number;
}

export const DEFAULT_SCORE_WEIGHTS: ScoreWeights = {
  timeliness: 0.3,
  quality: 0.3,
  scale: 0.25,
  agility: 0.15,
};

/** 本机参考规则。版本只追加，不覆盖历史版本。 */
export interface ScorePolicy {
  readonly version: string;
  readonly effectiveFrom: string;
  readonly minOrders: number;
  readonly minInspections: number;
  readonly weights: Readonly<ScoreWeights>;
  readonly a: number;
  readonly b: number;
}
export const SCORE_POLICIES: readonly ScorePolicy[] = [
  {
    version: 'V1',
    effectiveFrom: '1900-01',
    minOrders: 3,
    minInspections: 3,
    weights: DEFAULT_SCORE_WEIGHTS,
    a: RATING_A,
    b: RATING_B,
  },
] as const;
export function scorePolicy(
  periodEnd: string,
  policies = SCORE_POLICIES,
): ScorePolicy {
  if (!policies.length) throw new Error('未配置参考评级规则');
  return (
    [...policies]
      .reverse()
      .find((p) => !periodEnd || p.effectiveFrom <= periodEnd) ?? policies[0]
  );
}
