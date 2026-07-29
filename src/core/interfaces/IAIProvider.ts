import type { GenerateParams, GeneratedResponse } from '../types.js';

export interface IAIProvider {
  readonly name: string;
  readonly model: string;

  generateResponse(params: GenerateParams): Promise<GeneratedResponse>;
}
