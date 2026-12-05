// Chat Completions prompt_tokens includes cached tokens; split explicit cache details once.
const count = n => Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
export function assistantCostMilli(price, inputTokens, outputTokens, usage) {
  const input = count(inputTokens), output = count(outputTokens);
  const details = usage?.prompt_tokens_details || {};
  const read = Math.min(input, count(details.cached_tokens));
  const write = Math.min(input - read, count(details.cache_creation_tokens));
  return Math.ceil(((input - read - write) * price.input +
    read * (price.cacheRead ?? price.input) + write * (price.cacheWrite ?? price.input) +
    output * price.output) / 1e6);
}
export function assistantHoldMilli(price, inputTokens, outputTokens) {
  return Math.ceil((count(inputTokens) * Math.max(price.input, price.cacheWrite ?? price.input, price.cacheRead ?? price.input) + count(outputTokens) * price.output) / 1e6);
}
