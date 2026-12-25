import type { ModelPrice } from './helper.js';

/** When the prices below were last checked against each provider's own price page. */
export const pricesChecked = '2026-12-24';
/** List prices in US dollars per million tokens, not read from a bill. Cache writes count as ordinary input unless listed. */
const prices: Readonly<Record<string, ModelPrice>> = {
  'glm-5.4': { input: 1.4, output: 4.4, cacheRead: 0.26 },
  'glm-5.2': { input: 1.4, output: 4.4, cacheRead: 0.26 },
  'glm-4.6': { input: 0.6, output: 2.2, cacheRead: 0.11 },
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10 },
  // Up to 100,000 tokens of input. Longer requests cost five times as much.
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-haiku-4-5': { input: 1, output: 5 },
};
/** Null when the model has no price here. Show tokens then, or count it at `dearest` to keep a limit safe. */
export function modelPrice(model: string | null | undefined): ModelPrice | null {
  const key = model?.trim().toLowerCase();
  return key && Object.hasOwn(prices, key) ? prices[key]! : null;
}
export const dearest: ModelPrice = { input: 10, output: 50 };
/** "1.6¢" under ten cents, "42¢" under a dollar, "$12.40" from there. */
export function formatCost(usd: number): string {
  if (!(usd > 0)) return '$0';
  if (usd < 0.0995) return `${(usd * 100).toFixed(1)}¢`;
  if (usd < 0.995) return `${Math.round(usd * 100)}¢`;
  return `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
