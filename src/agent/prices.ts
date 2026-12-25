/**
 * Gemini list prices in USD per million tokens (Gemini API, checked 23 Dec 2026). Genie runs on the
 * free tier, so what it really costs is zero; these show what the same traffic would cost on a paid
 * plan. Used by the evals' cost per task and by the trace under each reply.
 */
export const PRICES: Readonly<Record<string, { input: number; output: number }>> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite-preview": { input: 0.25, output: 1.5 },
  "gemini-3-flash-preview": { input: 0.5, output: 3 },
  "gemini-3.6-flash": { input: 0.75, output: 3.75 }, // introductory price through 31 Dec 2026
};

/** List-price cost of one model call in USD, or null for a model without a known price. */
export function costUsd(model: string | null | undefined, tokensIn: number, tokensOut: number): number | null {
  const price = model ? PRICES[model] : undefined;
  return price ? (tokensIn * price.input + tokensOut * price.output) / 1e6 : null;
}
