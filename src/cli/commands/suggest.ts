import chalk from 'chalk';
import inquirer from 'inquirer';
import type { IAIProvider } from '../../core/interfaces/IAIProvider.js';
import type { IStorage } from '../../core/interfaces/IStorage.js';
import type { IMessagePlatform } from '../../core/interfaces/IMessagePlatform.js';
import { Pipeline } from '../../pipeline/index.js';

export async function suggestCommand(
  messageId: string,
  provider: IAIProvider,
  storage: IStorage,
  platform: IMessagePlatform,
  context?: string,
): Promise<void> {
  const pipeline = new Pipeline(platform, provider, storage);

  try {
    const message = await storage.getMessage(messageId);
    if (!message) {
      console.error(chalk.red(`Message ${messageId} not found`));
      process.exit(1);
    }

    console.log(chalk.cyan(`\n💭 Generating response for ${message.contactName}...\n`));

    const result = await pipeline.generateSuggestion(messageId, context, message);

    console.log(chalk.green('💡 Suggested response:\n'));
    console.log(chalk.white(result.response.content));
    console.log();

    const prompt = inquirer.createPromptModule();
    const { action: decision } = await prompt<{ action: string }>([
      {
        type: 'list',
        name: 'action',
        message: 'What do you want to do?',
        choices: [
          { name: 'Send as is', value: 'accept' },
          { name: 'Edit and send', value: 'edit' },
          { name: 'Reject', value: 'reject' },
        ],
      },
    ]);

    if (decision === 'accept') {
      await pipeline.acceptSuggestion(result.suggestion.id, message);
      console.log(chalk.green('\n✓ Response sent!'));
    } else if (decision === 'edit') {
      const { edited } = await prompt<{ edited: string }>([
        {
          type: 'editor',
          name: 'edited',
          message: 'Edit the response:',
          default: result.response.content,
        },
      ]);
      if (edited.trim()) {
        await pipeline.editAndSend(result.suggestion.id, edited, message);
        console.log(chalk.green('\n✓ Edited response sent!'));
      }
    } else {
      await pipeline.rejectSuggestion(result.suggestion.id);
      console.log(chalk.yellow('\n✗ Response rejected'));
    }
  } catch (err) {
    console.error(chalk.red(`Error: ${err instanceof Error ? err.message : err}`));
    process.exit(1);
  }
}
