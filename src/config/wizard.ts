import inquirer from 'inquirer'
import chalk from 'chalk'
import type { AppConfig } from '../core/types.js'
import { loadConfig, saveConfig } from './index.js'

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

  const config: AppConfig = {
    gemini: { apiKey: geminiKey, model },
    anthropic: anthropicConfig,
    defaultProvider: 'gemini',
  }

  await saveConfig(config)

  console.log(chalk.green('\n✅ Configuration saved!\n'))

  return config
}
