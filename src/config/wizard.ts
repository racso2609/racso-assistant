import inquirer from 'inquirer';
import chalk from 'chalk';
import { execSync } from 'node:child_process';
import type { AppConfig } from '../core/types.js';
import { loadConfig, saveConfig } from './index.js';
import { GoogleContacts } from '../contacts/index.js';

function merge(base: AppConfig, patch: Partial<AppConfig>): AppConfig {
  return { ...base, ...patch, defaultProvider: patch.defaultProvider || base.defaultProvider };
}

async function configureGemini(existing?: AppConfig): Promise<AppConfig> {
  const { geminiKey } = await inquirer.prompt<{ geminiKey: string }>([
    {
      type: 'input',
      name: 'geminiKey',
      message: 'Enter your Gemini API key:',
      default: existing?.gemini?.apiKey || '',
      validate: (v: string) => v.length > 0 || 'API key is required',
    },
  ]);

  const { model } = await inquirer.prompt<{ model: string }>([
    {
      type: 'list',
      name: 'model',
      message: 'Select Gemini model:',
      choices: [
        { name: 'gemini-3.6-flash (fast, balanced, recommended)', value: 'gemini-3.6-flash' },
        { name: 'gemini-omni-flash-preview (multimodal)', value: 'gemini-omni-flash-preview' },
      ],
      default: existing?.gemini?.model || 'gemini-3.6-flash',
    },
  ]);

  return merge(existing || { defaultProvider: 'gemini' }, { gemini: { apiKey: geminiKey, model } });
}

async function configureAnthropic(existing?: AppConfig): Promise<AppConfig> {
  const { enable } = await inquirer.prompt<{ enable: boolean }>([
    {
      type: 'confirm',
      name: 'enable',
      message: 'Configure Anthropic (Claude)?',
      default: !!existing?.anthropic,
    },
  ]);

  if (!enable) return merge(existing || { defaultProvider: 'gemini' }, { anthropic: undefined });

  const { anthropicKey } = await inquirer.prompt<{ anthropicKey: string }>([
    {
      type: 'input',
      name: 'anthropicKey',
      message: 'Anthropic API key:',
      default: existing?.anthropic?.apiKey || '',
      validate: (v: string) => v.length > 0 || 'API key is required',
    },
  ]);

  return merge(existing || { defaultProvider: 'gemini' }, {
    anthropic: { apiKey: anthropicKey, model: 'claude-sonnet-4-20250514' },
  });
}

async function configureGoogle(existing?: AppConfig): Promise<AppConfig> {
  const base = existing || { defaultProvider: 'gemini' };

  const { enable } = await inquirer.prompt<{ enable: boolean }>([
    {
      type: 'confirm',
      name: 'enable',
      message: 'Configure Google Contacts?',
      default: !!existing?.google,
    },
  ]);

  if (!enable) return merge(base, { google: undefined });

  console.log(
    chalk.dim(
      '\nSetup Google OAuth credentials in https://console.cloud.google.com (People API + OAuth Desktop App)\n',
    ),
  );

  const { clientId } = await inquirer.prompt<{ clientId: string }>([
    {
      type: 'input',
      name: 'clientId',
      message: 'Google OAuth Client ID:',
      default: existing?.google?.clientId || '',
      validate: (v: string) => v.length > 0 || 'Required',
    },
  ]);

  const { clientSecret } = await inquirer.prompt<{ clientSecret: string }>([
    {
      type: 'input',
      name: 'clientSecret',
      message: 'Google OAuth Client Secret:',
      default: existing?.google?.clientSecret || '',
      validate: (v: string) => v.length > 0 || 'Required',
    },
  ]);

  if (existing?.google?.refreshToken) {
    const { reuse } = await inquirer.prompt<{ reuse: boolean }>([
      {
        type: 'confirm',
        name: 'reuse',
        message: 'Reuse existing authorization?',
        default: true,
      },
    ]);
    if (reuse) {
      return merge(base, {
        google: { clientId, clientSecret, refreshToken: existing.google.refreshToken },
      });
    }
  }

  const contacts = new GoogleContacts(clientId, clientSecret);
  const authUrl = contacts.getAuthUrl();

  console.log(chalk.cyan('\n🔗 Opening browser for Google authorization...'));
  try {
    execSync(`open "${authUrl}"`, { stdio: 'ignore' });
  } catch {
    console.log(chalk.dim(`  Open this URL manually:\n  ${authUrl}\n`));
  }

  try {
    const code = await contacts.waitForCode();
    const refreshToken = await contacts.setCode(code);
    console.log(chalk.green('✓ Google Contacts authorized!'));
    return merge(base, { google: { clientId, clientSecret, refreshToken } });
  } catch (e) {
    console.log(chalk.red(`✗ OAuth failed: ${e instanceof Error ? e.message : e}`));
    return base;
  }
}

export async function runWizard(): Promise<AppConfig> {
  console.log(chalk.bold('\n🔧 Message Assistant - Configuration Wizard\n'));

  let config = await loadConfig();

  while (true) {
    const geminiStatus = config.gemini?.apiKey ? chalk.green('✓') : chalk.red('✗');
    const anthropicStatus = config.anthropic?.apiKey ? chalk.green('✓') : chalk.dim('—');
    const googleStatus = config.google?.refreshToken
      ? chalk.green('✓')
      : config.google?.clientId
        ? chalk.yellow('○')
        : chalk.dim('—');

    const { section } = await inquirer.prompt<{ section: string }>([
      {
        type: 'list',
        name: 'section',
        message: 'What do you want to configure?',
        choices: [
          {
            name: `${geminiStatus} Gemini API (${config.gemini?.model || 'not set'})`,
            value: 'gemini',
          },
          { name: `${anthropicStatus} Anthropic / Claude`, value: 'anthropic' },
          { name: `${googleStatus} Google Contacts (for /send)`, value: 'google' },
          new (inquirer as any).Separator(),
          { name: `💾 Save and exit`, value: 'save' },
          { name: `🚪 Exit without saving`, value: 'exit' },
        ],
      },
    ]);

    if (section === 'save') break;
    if (section === 'exit') {
      console.log(chalk.yellow('\nConfiguration unchanged.\n'));
      return config;
    }

    if (section === 'gemini') config = await configureGemini(config);
    else if (section === 'anthropic') config = await configureAnthropic(config);
    else if (section === 'google') config = await configureGoogle(config);
  }

  await saveConfig(config);
  console.log(chalk.green('\n✅ Configuration saved!\n'));

  return config;
}
