const REQUEST_TIMEOUT_MS = 60_000
const defaultBaseUrl = 'https://api.openai.com/v1'

export class AiProviderError extends Error {
  // status is 504 for timeouts and 502 for network or malformed-response
  // failures; upstream HTTP errors keep the provider's own status.
  constructor(message, status = 502) {
    super(message)
    this.name = 'AiProviderError'
    this.status = status
  }
}

// Returns null when AI is not configured (PARAUTA_AI_API_KEY and
// PARAUTA_AI_MODEL are both required), so callers can disable AI features.
// Talks to any OpenAI-compatible chat completions endpoint.
export function createAiProvider(env = process.env, fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS) {
  const apiKey = env.PARAUTA_AI_API_KEY?.trim()
  const model = env.PARAUTA_AI_MODEL?.trim()
  if (!apiKey || !model) return null
  const baseUrl = (env.PARAUTA_AI_BASE_URL?.trim() || defaultBaseUrl).replace(/\/+$/, '')

  return {
    async complete({ system, prompt }) {
      const messages = [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: prompt },
      ]
      try {
        const response = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ model, messages }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        // The response body is never included in errors: it may echo request data.
        if (!response.ok) {
          throw new AiProviderError(`AI provider returned ${response.status}`, response.status)
        }
        // The timeout signal also covers reading the body.
        const data = await response.json().catch((error) => {
          if (error?.name === 'TimeoutError') throw error
          return null
        })
        const text = data?.choices?.[0]?.message?.content
        if (typeof text !== 'string') {
          throw new AiProviderError('AI provider returned an unexpected response')
        }
        return text
      } catch (error) {
        if (error instanceof AiProviderError) throw error
        if (error?.name === 'TimeoutError') throw new AiProviderError('AI provider request timed out', 504)
        throw new AiProviderError('AI provider request failed')
      }
    },
  }
}
