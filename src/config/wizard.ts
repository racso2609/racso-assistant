import inquirer from 'inquirer'
import chalk from 'chalk'
import { execSync } from 'node:child_process'
import type { AppConfig } from '../core/types.js'
import { loadConfig, saveConfig } from './index.js'
import { GoogleContacts } from '../contacts/index.js'

export async function runWizard(): Promise<AppConfig> {
  console.log(chalk.bold('\n🔧 Message Assistant - Configuration Wizard\n'))

  const { geminiKey } = await inquirer.prompt<{ geminiKey: string }>([
    {
      type: 'input',
      name: 'geminiKey',
      message: 'Enter your Gemini API key:',
      validate: (v: string) => v.length > 0 || 'API key is required',
    },
  ])

  const { model } = await inquirer.prompt<{ model: string }>([
    {
      type: 'list',
      name: 'model',
      message: 'Select Gemini model:',
      choices: [
        { name: 'gemini-3.6-flash (fast, balanced, recommended)', value: 'gemini-3.6-flash' },
        { name: 'gemini-omni-flash-preview (multimodal)', value: 'gemini-omni-flash-preview' },
      ],
      default: 'gemini-3.6-flash',
    },
  ])

  const { addAnthropic } = await inquirer.prompt<{ addAnthropic: boolean }>([
    {
      type: 'confirm',
      name: 'addAnthropic',
      message: 'Do you want to configure Anthropic (Claude) as a secondary provider?',
      default: false,
    },
  ])

  let anthropicConfig: { apiKey: string; model?: string } | undefined

  if (addAnthropic) {
    const { anthropicKey } = await inquirer.prompt<{ anthropicKey: string }>([
      {
        type: 'input',
        name: 'anthropicKey',
        message: 'Enter your Anthropic API key:',
        validate: (v: string) => v.length > 0 || 'API key is required',
      },
    ])

    anthropicConfig = { apiKey: anthropicKey, model: 'claude-sonnet-4-20250514' }
  }

  const { setupGoogle } = await inquirer.prompt<{ setupGoogle: boolean }>([
    {
      type: 'confirm',
      name: 'setupGoogle',
      message: 'Do you want to configure Google Contacts integration? (for /send command)',
      default: false,
    },
  ])

  let googleConfig: { clientId: string; clientSecret: string; refreshToken?: string } | undefined

  if (setupGoogle) {
    console.log(chalk.dim('\nSetup Google OAuth credentials in https://console.cloud.google.com (People API + OAuth Desktop App)\n'))

    const { clientId } = await inquirer.prompt<{ clientId: string }>([
      { type: 'input', name: 'clientId', message: 'Google OAuth Client ID:', validate: (v: string) => v.length > 0 || 'Required' },
    ])

    const { clientSecret } = await inquirer.prompt<{ clientSecret: string }>([
      { type: 'input', name: 'clientSecret', message: 'Google OAuth Client Secret:', validate: (v: string) => v.length > 0 || 'Required' },
    ])

    const contacts = new GoogleContacts(clientId, clientSecret)

    const authUrl = contacts.getAuthUrl()
    console.log(chalk.cyan('\n🔗 Opening browser for Google authorization...'))
    try {
      execSync(`open "${authUrl}"`, { stdio: 'ignore' })
    } catch {
      console.log(chalk.dim(`  Open this URL manually:\n  ${authUrl}\n`))
    }

    try {
      const code = await contacts.waitForCode()
      const refreshToken = await contacts.setCode(code)
      googleConfig = { clientId, clientSecret, refreshToken }
      console.log(chalk.green('✓ Google Contacts authorized!'))
    } catch (e) {
      console.log(chalk.red(`✗ OAuth failed: ${e instanceof Error ? e.message : e}`))
      console.log(chalk.yellow('  You can reconfigure later with `ma config`'))
    }
  }

  const config: AppConfig = {
    gemini: { apiKey: geminiKey, model },
    anthropic: anthropicConfig,
    google: googleConfig,
    defaultProvider: 'gemini',
  }

  await saveConfig(config)

  console.log(chalk.green('\n✅ Configuration saved!\n'))

  return config
}
