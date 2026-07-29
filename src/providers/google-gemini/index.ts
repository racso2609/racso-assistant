import { GoogleGenerativeAI } from '@google/generative-ai';
import chalk from 'chalk';
import type { IAIProvider } from '../../core/interfaces/IAIProvider.js';
import type { GenerateParams, GeneratedResponse } from '../../core/types.js';
import { ProviderError } from '../../core/errors.js';
import { buildSystemPrompt, buildUserPrompt } from '../../pipeline/prompt.js';
import { retryWithBackoff, getErrorStatus, errorIncludes } from '../../core/retry.js';

const RETRYABLE_NETWORK_CODES = [
  'ECONNRESET',
  'ETIMEDOUT',
  'ENETUNREACH',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'EHOSTUNREACH',
];
const RETRYABLE_STATUS_MESSAGES = [
  '429',
  '500',
  '502',
  '503',
  '504',
  'RESOURCE_EXHAUSTED',
  'UNAVAILABLE',
  'INTERNAL',
  'deadline exceeded',
  'timeout',
  'try again',
  'overloaded',
];

function isRetryableGeminiError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (typeof status === 'string' && RETRYABLE_NETWORK_CODES.includes(status)) return true;
  if (typeof status === 'number' && status >= 500) return true;
  return errorIncludes(err, [...RETRYABLE_NETWORK_CODES, ...RETRYABLE_STATUS_MESSAGES]);
}

export class GeminiProvider implements IAIProvider {
  readonly name = 'gemini';
  readonly model: string;
  private client: GoogleGenerativeAI;

  constructor(apiKey: string, model = 'gemini-3.6-flash') {
    this.client = new GoogleGenerativeAI(apiKey);
    this.model = model;
  }

  async generateResponse(params: GenerateParams): Promise<GeneratedResponse> {
    try {
      const model = this.client.getGenerativeModel({
        model: this.model,
        systemInstruction: buildSystemPrompt(),
      });

      const history = params.messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

      const chat = model.startChat({ history });
      const userPrompt = buildUserPrompt(params);

      const result = await retryWithBackoff(() => chat.sendMessage(userPrompt), {
        maxAttempts: 4,
        baseDelayMs: 1000,
        maxDelayMs: 8000,
        isRetryable: isRetryableGeminiError,
        onRetry: (attempt, err, delayMs) => {
          const reason = err instanceof Error ? err.message : String(err);
          console.log(
            chalk.yellow(`  ↻ Gemini retry ${attempt + 1}/4 in ${delayMs}ms (${reason})`),
          );
        },
      });

      const text = result.response.text();
      if (!text) {
        throw new ProviderError('gemini', 'Empty response from model');
      }

      return {
        content: text,
        model: this.model,
        provider: this.name,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      throw new ProviderError('gemini', err instanceof Error ? err.message : 'Unknown error');
    }
  }
}
