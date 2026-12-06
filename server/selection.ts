import type { ProviderKey, Quote } from '../shared/types.ts';

type Selection = { provider: ProviderKey; type: 'llm' | 'rule-based'; summary: string };

export function llmReady() { return Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_MODEL); }

export async function selectOffer(quotes: Quote[], digit: number, budget: number): Promise<Selection> {
  const eligible = quotes.filter(offer => offer.price <= budget && offer.targetCount > 0);
  if (!eligible.length) throw new Error('No verified provider quote fits this run’s budget.');
  const ranked = [...eligible].sort((left, right) => right.targetCount - left.targetCount || left.price - right.price || left.provider.localeCompare(right.provider));
  const describe = (offer: Quote) => `${offer.name} offers ${offer.targetCount} digit-${digit} samples in a ${offer.sampleCount}-sample pack for ${offer.price} test MIRA. The authorized budget is ${budget} MIRA.`;
  if (!llmReady()) return { provider: ranked[0].provider, type: 'rule-based', summary: describe(ranked[0]) };

  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', signal: AbortSignal.timeout(12_000),
      headers: { 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL, store: false, max_output_tokens: 400, parallel_tool_calls: false,
        instructions: 'Select one verified offer to improve classifier recall for its weakest digit. Prefer more targeted samples within the authorized budget. Balance cost when target counts are similar. Use the selection tool with one offered identifier. This is selection only and has no transaction authority.',
        input: JSON.stringify({ digit, budget, offers: eligible.map(({ provider, price, sampleCount, targetCount }) => ({ provider, price, sampleCount, targetCount })) }),
        tools: [{ type: 'function', name: 'select_offer', description: 'Select one already-verified provider offer.', strict: true,
          parameters: { type: 'object', properties: { provider: { type: 'string', enum: eligible.map(offer => offer.provider) } },
            required: ['provider'], additionalProperties: false } }],
        tool_choice: { type: 'function', name: 'select_offer' },
      }),
    });
    if (!response.ok) throw new Error('Model request failed');
    const result = await response.json() as { output?: { type: string; name?: string; arguments?: string }[] };
    const call = result.output?.find(item => item.type === 'function_call' && item.name === 'select_offer');
    const chosen = eligible.find(offer => call?.arguments && JSON.parse(call.arguments).provider === offer.provider);
    if (!chosen) throw new Error('No verified tool selection');
    return { provider: chosen.provider, type: 'llm', summary: describe(chosen) };
  } catch {
    return { provider: ranked[0].provider, type: 'rule-based', summary: `${describe(ranked[0])} The model endpoint did not return a valid choice, so the deterministic ranking was used.` };
  }
}
