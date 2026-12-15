import type { DesignModel, DesignUsage } from './designChatProtocol'

// USD per million Fast tokens. https://developers.openai.com/api/docs/pricing
// Standard rates are half Fast. Web searches are $10 / 1,000 at either tier.
const rates: Record<DesignModel, [number, number, number, number, number]> = {
  'gpt-6.3-astra': [16, 0.8, 20, 40, 80],
  'gpt-6.2-sol': [4, 0.2, 5, 10, 20],
  'gpt-6.1-terra': [2, 0.1, 2.5, 5, 10],
  'gpt-6-luna': [0.2, 0.02, 0.25, 0.5, 1],
}

type Usage = {
  input_tokens?: number
  output_tokens?: number
  input_tokens_details?: {
    cached_tokens?: number
    cache_write_tokens?: number
    cache_write_tokens_details?: { ttl_12h_tokens?: number; ttl_30m_tokens?: number }
  }
  output_tokens_details?: { reasoning_tokens?: number }
}

export function designMeter(model: DesignModel) {
  const total: DesignUsage = {
    requests: 0,
    input: 0,
    cached: 0,
    written: 0,
    longWrites: 0,
    output: 0,
    reasoning: 0,
    searches: 0,
    estimatedUsd: 0,
  }
  const seen = new Set<string>()
  return {
    total,
    record(raw: unknown, tier: unknown, searchIds: string[]) {
      const usage = raw as Usage | undefined
      if (!usage?.input_tokens) {
        total.partial = true
        return
      }
      const input = usage.input_tokens
      const details = usage.input_tokens_details
      const cached = details?.cached_tokens ?? 0
      const written = details?.cache_write_tokens ?? 0
      const split = details?.cache_write_tokens_details
      // Unknown retention is estimated at the default 30-minute rate.
      const longWrites =
        split?.ttl_12h_tokens ?? Math.max(0, written - (split?.ttl_30m_tokens ?? written))
      const output = usage.output_tokens ?? 0
      const reasoning = usage.output_tokens_details?.reasoning_tokens ?? 0
      if (usage.output_tokens == null || (written && !split)) total.partial = true
      const searches = seen.size
      for (const id of searchIds) seen.add(id)
      const [fresh, read, short, long, generated] = rates[model]
      // Both cache categories are included in input. Reasoning is included in output.
      const tokenCost =
        (input - cached - written) * fresh +
        cached * read +
        (written - longWrites) * short +
        longWrites * long +
        output * generated
      const estimatedUsd =
        (tokenCost * (tier === 'default' || tier === 'standard' ? 0.5 : 1)) / 1e6 +
        (seen.size - searches) * 0.01
      total.requests++
      total.input += input
      total.cached += cached
      total.written += written
      total.longWrites += longWrites
      total.output += output
      total.reasoning += reasoning
      total.searches = seen.size
      total.estimatedUsd += estimatedUsd
      return { input, cached, written, longWrites, output, reasoning, estimatedUsd }
    },
  }
}
