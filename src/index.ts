#!/usr/bin/env node
import { loadConfig } from './config/index.js';
import { runWizard } from './config/wizard.js';
import { runCLI } from './cli/index.js';

process.on('SIGINT', () => process.exit(0));

async function main() {
  const userArgs = process.argv.slice(2).filter((a) => !a.endsWith('.ts') && !a.endsWith('.js'));

  const commands = ['listen', 'suggest', 'history', 'config'];
  const hasCommand = userArgs.some((a) => commands.includes(a));
  const isHelp = userArgs.some((a) => ['--help', '-h', '--version', '-V'].includes(a));

  if (hasCommand && !isHelp) {
    const config = await loadConfig();
    if (!config.gemini?.apiKey) {
      console.log("Welcome to Message Assistant! Let's set up your configuration.\n");
      await runWizard();
    }
  }

  await runCLI(process.argv);
}

main().catch((err) => {
  if (err instanceof Error && err.name === 'ExitPromptError') return;
  console.error('Fatal error:', err);
  process.exit(1);
});
