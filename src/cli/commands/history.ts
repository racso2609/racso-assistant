import chalk from 'chalk';
import type { IStorage } from '../../core/interfaces/IStorage.js';

export async function historyCommand(storage: IStorage, conversationId?: string): Promise<void> {
  try {
    if (conversationId) {
      const messages = await storage.getConversation(conversationId);
      if (messages.length === 0) {
        console.log(chalk.yellow('No messages found'));
        return;
      }

      console.log(chalk.bold(`\n📋 Conversation: ${messages[0].contactName}\n`));
      for (const msg of messages) {
        const prefix =
          msg.role === 'received'
            ? chalk.cyan(`${msg.contactName}:`)
            : msg.role === 'sent'
              ? chalk.green('You:')
              : chalk.yellow('AI suggestion:');
        console.log(`  ${prefix} ${msg.content}`);
      }
    } else {
      const conversations = await storage.getConversations();
      if (conversations.length === 0) {
        console.log(chalk.yellow('No conversations yet'));
        return;
      }

      console.log(chalk.bold('\n📋 Recent conversations:\n'));
      for (const conv of conversations) {
        const lastMsg = conv.lastMessage
          ? chalk.dim(` - "${conv.lastMessage.slice(0, 50)}..."`)
          : '';
        console.log(
          `  ${chalk.bold(conv.contactName)} ${chalk.dim(`(${conv.platform})`)}` +
            ` ${chalk.dim(`- ${conv.messageCount} messages`)}` +
            lastMsg,
        );
      }
    }
  } catch (err) {
    console.error(chalk.red(`Error: ${err instanceof Error ? err.message : err}`));
    process.exit(1);
  }
}
