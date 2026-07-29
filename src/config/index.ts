import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../core/types.js'
import { ConfigError } from '../core/errors.js'

const CONFIG_DIR = join(homedir(), '.config', 'message-assistant')
const CONFIG_PATH = join(CONFIG_DIR, 'config.json')

const defaultConfig: AppConfig = {
  defaultProvider: 'gemini',
}

export async function loadConfig(): Promise<AppConfig> {
  try {
    const raw = await readFile(CONFIG_PATH, 'utf-8')
    return { ...defaultConfig, ...JSON.parse(raw) }
  } catch {
    return { ...defaultConfig }
  }
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true })
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8')
}

export function getConfigPath(): string {
  return CONFIG_PATH
}

export function validateProviderConfig(config: AppConfig, provider: string): string | null {
  if (provider === 'gemini') {
    if (!config.gemini?.apiKey) return 'GEMINI_API_KEY not configured'
    return null
  }
  if (provider === 'anthropic') {
    if (!config.anthropic?.apiKey) return 'ANTHROPIC_API_KEY not configured'
    return null
  }
  return `Unknown provider: ${provider}`
}
