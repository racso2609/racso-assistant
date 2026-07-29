import { Command } from 'commander';
import chalk from 'chalk';
import { loadConfig, validateProviderConfig } from '../config/index.js';
import { SQLiteStorage } from '../storage/sqlite/index.js';
import { GeminiProvider } from '../providers/google-gemini/index.js';
import { WhatsappPlatform } from '../platforms/whatsapp/index.js';
import { configCommand } from './commands/config.js';
import { listenCommand } from './commands/listen.js';
import { suggestCommand } from './commands/suggest.js';
import { historyCommand } from './commands/history.js';
import { GoogleContacts } from '../contacts/index.js';
import type { IAIProvider } from '../core/interfaces/IAIProvider.js';
import { registerRuntimeResources, shutdownGracefully } from './lifecycle.js';

export async function runCLI(argv: string[]): Promise<void> {
  const config = await loadConfig();

  const program = new Command()
    .name('ma')
    .description('Message Assistant - AI-powered messaging helper')
    .version('0.1.0');

  program.command('config').description('Run the configuration wizard').action(configCommand);

  program
    .command('listen')
    .description('Start listening for incoming messages')
    .option('-p, --provider <name>', 'AI provider to use (gemini)', config.defaultProvider)
    .action(async (options) => {
      const cfg = await loadConfig();

      const err = validateProviderConfig(cfg, options.provider);
      if (err) {
        console.error(chalk.red(`✗ ${err}`));
        console.log(chalk.yellow('Run `ma config` to set up your API keys'));
        process.exit(1);
      }

      let provider: IAIProvider;
      if (options.provider === 'gemini' && cfg.gemini) {
        provider = new GeminiProvider(cfg.gemini.apiKey, cfg.gemini.model);
      } else {
        console.error(chalk.red(`Provider "${options.provider}" not configured`));
        console.log(chalk.yellow('Run `ma config` to set up your API keys'));
        process.exit(1);
      }

      const storage = new SQLiteStorage();
      const platform = new WhatsappPlatform(cfg.whatsapp?.sessionPath);

      const contacts =
        cfg.google?.clientId && cfg.google?.clientSecret
          ? new GoogleContacts(
              cfg.google.clientId,
              cfg.google.clientSecret,
              cfg.google.refreshToken,
            )
          : null;

      registerRuntimeResources({ platform, storage });

      try {
        await listenCommand(platform, provider, storage, contacts);
      } catch (e) {
        console.error(chalk.red(`Fatal error: ${e instanceof Error ? e.message : e}`));
        await shutdownGracefully('error');
      }
    });

  program
    .command('suggest')
    .description('Generate a response suggestion for a message')
    .argument('<message-id>', 'Message ID to respond to')
    .option('-c, --context <text>', 'Context or intention for the response')
    .option('-p, --provider <name>', 'AI provider to use', config.defaultProvider)
    .action(async (messageId, options) => {
      const cfg = await loadConfig();

      const err = validateProviderConfig(cfg, options.provider);
      if (err) {
        console.error(chalk.red(`✗ ${err}`));
        console.log(chalk.yellow('Run `ma config` to set up your API keys'));
        process.exit(1);
      }

      let provider: IAIProvider;
      if (options.provider === 'gemini' && cfg.gemini) {
        provider = new GeminiProvider(cfg.gemini.apiKey, cfg.gemini.model);
      } else {
        console.error(chalk.red(`Provider "${options.provider}" not configured`));
        console.log(chalk.yellow('Run `ma config` to set up your API keys'));
        process.exit(1);
      }

      const storage = new SQLiteStorage();
      const platform = new WhatsappPlatform(cfg.whatsapp?.sessionPath);

      registerRuntimeResources({ storage });

      await suggestCommand(messageId, provider, storage, platform, options.context);
      await shutdownGracefully('done');
    });

  program
    .command('history')
    .description('View conversation history')
    .argument('[conversation-id]', 'Conversation ID to view')
    .action(async (conversationId) => {
      const storage = new SQLiteStorage();
      registerRuntimeResources({ storage });
      await historyCommand(storage, conversationId);
      await shutdownGracefully('done');
    });

  await program.parseAsync(argv);
}
