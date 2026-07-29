import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import chalk from 'chalk';
import type { AppConfig } from '../core/types.js';

const CONFIG_DIR = join(homedir(), '.config', 'message-assistant');
const CONFIG_PATH = join(CONFIG_DIR, 'config.json');

const defaultConfig: AppConfig = {
  defaultProvider: 'gemini',
};

function applyEnvOverrides(config: AppConfig): AppConfig {
  const merged: AppConfig = { ...config };

  const geminiKey = process.env.GEMINI_API_KEY;
  if (!merged.gemini && geminiKey) {
    merged.gemini = {
      apiKey: geminiKey,
      ...(process.env.GEMINI_MODEL ? { model: process.env.GEMINI_MODEL } : {}),
    };
  }

  const googleClientId = process.env.GOOGLE_CLIENT_ID;
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!merged.google && googleClientId && googleClientSecret) {
    merged.google = {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      ...(process.env.GOOGLE_REFRESH_TOKEN
        ? { refreshToken: process.env.GOOGLE_REFRESH_TOKEN }
        : {}),
    };
  }

  return merged;
}

export async function loadConfig(): Promise<AppConfig> {
  let raw: string;
  try {
    raw = await readFile(CONFIG_PATH, 'utf-8');
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== 'ENOENT') {
      console.warn(
        chalk.yellow(
          `⚠ Could not read config at ${CONFIG_PATH}: ${e instanceof Error ? e.message : e}`,
        ),
      );
    }
    return applyEnvOverrides({ ...defaultConfig });
  }
  try {
    return applyEnvOverrides({ ...defaultConfig, ...JSON.parse(raw) });
  } catch (e) {
    console.warn(
      chalk.yellow(
        `⚠ Config at ${CONFIG_PATH} is not valid JSON — using defaults. Run \`ma config\` to fix it.\n  (${e instanceof Error ? e.message : e})`,
      ),
    );
    return applyEnvOverrides({ ...defaultConfig });
  }
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
}

export function getConfigPath(): string {
  return CONFIG_PATH;
}

export function validateProviderConfig(config: AppConfig, provider: string): string | null {
  if (provider === 'gemini') {
    if (!config.gemini?.apiKey) return 'GEMINI_API_KEY not configured';
    return null;
  }
  return `Unknown provider: ${provider}`;
}
