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
    .option(
      '-p, --provider <name>',
      'AI provider to use (gemini, anthropic)',
      config.defaultProvider,
    )
    .action(async (options) => {
      const cfg = await loadConfig();

      const err = validateProviderConfig(cfg, options.provider);
      if (err) {
        console.error(chalk.red(`✗ ${err}`));
        console.log(chalk.yellow('Run `ma config` to set up your API keys'));
        process.exit(1);
      }

      const storage = new SQLiteStorage();

      let provider;
      if (options.provider === 'gemini' && cfg.gemini) {
        provider = new GeminiProvider(cfg.gemini.apiKey, cfg.gemini.model);
      } else if (options.provider === 'anthropic' && cfg.anthropic) {
        console.error(chalk.red('Anthropic provider not yet implemented'));
        process.exit(1);
      } else {
        console.error(chalk.red(`Provider "${options.provider}" not configured`));
        process.exit(1);
      }

      const platform = new WhatsappPlatform(cfg.whatsapp?.sessionPath);

      const contacts =
        cfg.google?.clientId && cfg.google?.clientSecret
          ? new GoogleContacts(
              cfg.google.clientId,
              cfg.google.clientSecret,
              cfg.google.refreshToken,
            )
          : null;

      await listenCommand(platform, provider, storage, contacts);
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

      const storage = new SQLiteStorage();

      let provider;
      if (options.provider === 'gemini' && cfg.gemini) {
        provider = new GeminiProvider(cfg.gemini.apiKey, cfg.gemini.model);
      } else if (options.provider === 'anthropic' && cfg.anthropic) {
        console.error(chalk.red('Anthropic provider not yet implemented'));
        process.exit(1);
      } else {
        console.error(chalk.red(`Provider "${options.provider}" not configured`));
        process.exit(1);
      }

      const platform = new WhatsappPlatform(cfg.whatsapp?.sessionPath);

      await suggestCommand(messageId, provider, storage, platform, options.context);
      await storage.close();
    });

  program
    .command('history')
    .description('View conversation history')
    .argument('[conversation-id]', 'Conversation ID to view')
    .action(async (conversationId) => {
      const storage = new SQLiteStorage();
      await historyCommand(storage, conversationId);
      await storage.close();
    });

  await program.parseAsync(argv);
}
