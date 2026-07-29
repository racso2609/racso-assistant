import { GoogleGenerativeAI } from '@google/generative-ai'
import type { IAIProvider } from '../../core/interfaces/IAIProvider.js'
import type { GenerateParams, GeneratedResponse } from '../../core/types.js'
import { ProviderError } from '../../core/errors.js'
import { buildSystemPrompt, buildUserPrompt } from '../../pipeline/prompt.js'

export class GeminiProvider implements IAIProvider {
  readonly name = 'gemini'
  readonly model: string
  private client: GoogleGenerativeAI

  constructor(apiKey: string, model = 'gemini-2.5-flash') {
    this.client = new GoogleGenerativeAI(apiKey)
    this.model = model
  }

  async generateResponse(params: GenerateParams): Promise<GeneratedResponse> {
    try {
      const model = this.client.getGenerativeModel({
        model: this.model,
        systemInstruction: buildSystemPrompt(),
      })

      const history = params.messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }))

      const chat = model.startChat({ history })

      const userPrompt = buildUserPrompt(params)
      const result = await chat.sendMessage(userPrompt)

      const text = result.response.text()
      if (!text) {
        throw new ProviderError('gemini', 'Empty response from model')
      }

      return {
        content: text,
        model: this.model,
        provider: this.name,
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err
      throw new ProviderError(
        'gemini',
        err instanceof Error ? err.message : 'Unknown error'
      )
    }
  }
}
