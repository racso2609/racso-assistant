import type { IMessagePlatform } from './interfaces/IMessagePlatform.js';
import type { IAIProvider } from './interfaces/IAIProvider.js';

export class PlatformRegistry {
  private platforms = new Map<string, IMessagePlatform>();

  register(name: string, platform: IMessagePlatform): void {
    if (this.platforms.has(name)) {
      throw new Error(`Platform "${name}" is already registered`);
    }
    this.platforms.set(name, platform);
  }

  get(name: string): IMessagePlatform {
    const platform = this.platforms.get(name);
    if (!platform) {
      throw new Error(`Platform "${name}" not found. Available: ${this.list().join(', ')}`);
    }
    return platform;
  }

  list(): string[] {
    return Array.from(this.platforms.keys());
  }
}

export class ProviderRegistry {
  private providers = new Map<string, IAIProvider>();

  register(name: string, provider: IAIProvider): void {
    if (this.providers.has(name)) {
      throw new Error(`Provider "${name}" is already registered`);
    }
    this.providers.set(name, provider);
  }

  get(name: string): IAIProvider {
    const provider = this.providers.get(name);
    if (!provider) {
      throw new Error(`Provider "${name}" not found. Available: ${this.list().join(', ')}`);
    }
    return provider;
  }

  list(): string[] {
    return Array.from(this.providers.keys());
  }
}
