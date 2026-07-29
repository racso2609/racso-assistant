import chalk from 'chalk';
import inquirer from 'inquirer';
import type { IMessagePlatform } from '../../core/interfaces/IMessagePlatform.js';
import type { IAIProvider } from '../../core/interfaces/IAIProvider.js';
import type { IStorage } from '../../core/interfaces/IStorage.js';
import type { StoredMessage } from '../../core/types.js';
import { Pipeline } from '../../pipeline/index.js';
import type { GoogleContacts } from '../../contacts/index.js';

interface PendingChat {
  index: number;
  conversationId: string;
  contactName: string;
  contactId: string;
  messages: StoredMessage[];
  latestTimestamp: Date;
}

function cleanPhone(raw: string): string {
  return raw.replace(/[^\d+]/g, '');
}

function toWhatsAppId(phone: string): string {
  return `${cleanPhone(phone).replace(/^\+/, '')}@c.us`;
}

export async function listenCommand(
  platform: IMessagePlatform,
  provider: IAIProvider,
  storage: IStorage,
  contacts?: GoogleContacts | null,
): Promise<void> {
  const pipeline = new Pipeline(platform, provider, storage);
  const chats: PendingChat[] = [];
  let chatCounter = 0;

  const stored = await storage.getPendingMessages();
  for (const msg of stored) {
    if (!msg.id) continue;
    const existing = chats.find((c) => c.conversationId === msg.conversationId);
    if (existing) {
      existing.messages.push(msg);
      existing.messages.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      if (msg.createdAt > existing.latestTimestamp) existing.latestTimestamp = msg.createdAt;
    } else {
      chatCounter++;
      chats.push({
        index: chatCounter,
        conversationId: msg.conversationId,
        contactName: msg.contactName,
        contactId: msg.contactId,
        messages: [msg],
        latestTimestamp: msg.createdAt,
      });
    }
  }
  if (stored.length > 0) {
    const total = chats.reduce((s, c) => s + c.messages.length, 0);
    console.log(chalk.dim(`  Restored ${chats.length} chat(s) (${total} pending message(s))`));
  }

  console.log(chalk.bold('\n📡 Starting WhatsApp listener...\n'));

  platform.onMessage(async (msg) => {
    console.log(
      chalk.dim(
        `  callback invoked: from="${msg.fromName}" id="${msg.id}" content="${msg.content.slice(0, 60)}"`,
      ),
    );
    try {
      const stored = await pipeline.handleIncomingMessage(msg);

      const existing = chats.find((c) => c.conversationId === stored.conversationId);
      if (existing) {
        existing.messages.push(stored);
        existing.messages.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        existing.latestTimestamp = stored.createdAt;
        console.log(
          chalk.cyan(
            `\n💬 ${chalk.bold(msg.fromName)}: ${chalk.dim(msg.content.length > 80 ? msg.content.slice(0, 80) + '...' : msg.content)}`,
          ),
        );
        console.log(
          chalk.dim(
            `  [${existing.index}] ${existing.messages.length} message(s) — /suggest ${existing.index}`,
          ),
        );
      } else {
        chatCounter++;
        chats.push({
          index: chatCounter,
          conversationId: stored.conversationId,
          contactName: msg.fromName,
          contactId: msg.from,
          messages: [stored],
          latestTimestamp: stored.createdAt,
        });
        console.log(
          chalk.cyan(
            `\n[${chatCounter}] 💬 ${chalk.bold(msg.fromName)}: ${chalk.dim(msg.content.length > 80 ? msg.content.slice(0, 80) + '...' : msg.content)}`,
          ),
        );
        console.log(chalk.dim(`  /suggest ${chatCounter} to generate a response`));
      }
    } catch (err) {
      console.error(chalk.red('Error handling message:'), err);
    }
  });

  try {
    await platform.connect();
  } catch (err) {
    console.error(chalk.red('Failed to connect:'), err);
    process.exit(1);
  }

  console.log(chalk.green('\n✓ Listening for messages. Type /help for commands.\n'));

  const prompt = inquirer.createPromptModule();

  while (true) {
    const { action } = await prompt<{ action: string }>([
      {
        type: 'input',
        name: 'action',
        message: 'ma>',
        prefix: '',
      },
    ]);

    const trimmed = action.trim();

    if (trimmed === '/quit' || trimmed === '/exit') {
      console.log(chalk.yellow('\nDisconnecting...'));
      await platform.disconnect();
      await storage.close();
      process.exit(0);
    }

    if (trimmed === '/help') {
      console.log(chalk.bold('\nCommands:'));
      console.log('  /suggest <chat-id> [--context "..."]  Generate a response');
      console.log('  /list                                 Show pending chats');
      console.log('  /send <query>                         Search contacts and send a message');
      console.log('  /help                                 Show this help');
      console.log('  /quit                                 Disconnect and exit');
      continue;
    }

    if (trimmed === '/list') {
      if (chats.length === 0) {
        console.log(chalk.dim('No pending chats'));
      } else {
        for (const chat of chats) {
          const count = chat.messages.length;
          const last = chat.messages[count - 1];
          console.log(
            `  [${chat.index}] ${chalk.bold(chat.contactName)} (${count} message${count > 1 ? 's' : ''}): ${chalk.dim(last.content.slice(0, 60))}`,
          );
        }
      }
      continue;
    }

    const sendMatch = trimmed.match(/^\/send\s+(.+)/);
    if (sendMatch) {
      if (!contacts?.hasRefreshToken()) {
        console.log(
          chalk.red('Google Contacts not configured. Run `ma config` and set up Google OAuth.'),
        );
        continue;
      }

      const query = sendMatch[1].trim();
      console.log(chalk.cyan(`\n🔍 Searching contacts for "${query}"...`));

      try {
        const results = await contacts.search(query);

        if (results.length === 0) {
          console.log(chalk.yellow('No contacts found.'));
          continue;
        }

        console.log();
        for (let i = 0; i < results.length; i++) {
          const c = results[i];
          const phones =
            c.phoneNumbers.length > 0 ? c.phoneNumbers.join(', ') : chalk.dim('no phone');
          console.log(`  [${i + 1}] ${chalk.bold(c.name)} — ${phones}`);
        }
        console.log();

        const { pick } = await prompt<{ pick: string }>([
          { type: 'input', name: 'pick', message: 'Pick contact number (or blank to cancel):' },
        ]);

        if (!pick.trim()) continue;

        const pickIdx = parseInt(pick) - 1;
        const picked = results[pickIdx];
        if (!picked) {
          console.log(chalk.red('Invalid selection.'));
          continue;
        }

        if (picked.phoneNumbers.length === 0) {
          console.log(chalk.yellow('Selected contact has no phone numbers.'));
          continue;
        }

        let targetPhone = picked.phoneNumbers[0];
        if (picked.phoneNumbers.length > 1) {
          const { phonePick } = await prompt<{ phonePick: string }>([
            {
              type: 'list',
              name: 'phonePick',
              message: 'Which phone number?',
              choices: picked.phoneNumbers.map((p, i) => ({ name: p, value: String(i) })),
            },
          ]);
          targetPhone = picked.phoneNumbers[parseInt(phonePick)];
        }

        const { message } = await prompt<{ message: string }>([
          { type: 'input', name: 'message', message: `Message to ${picked.name}:` },
        ]);

        if (!message.trim()) continue;

        const waId = toWhatsAppId(targetPhone);
        console.log(chalk.cyan(`\n📤 Sending to ${picked.name} (${waId})...`));

        const sentId = await platform.sendMessage({ to: waId, content: message.trim() });
        console.log(chalk.green(`✓ Message sent! (id: ${sentId})`));
      } catch (err) {
        console.error(chalk.red(`Error: ${err instanceof Error ? err.message : err}`));
      }
      continue;
    }

    const suggestMatch = trimmed.match(/^\/suggest\s+(\d+)(?:\s+--context\s+"(.+?)")?$/);
    if (suggestMatch) {
      const idx = parseInt(suggestMatch[1]);
      const context = suggestMatch[2];

      const chat = chats.find((c) => c.index === idx);
      if (!chat) {
        console.log(chalk.red(`Invalid id: ${idx}. Use /list to see available chats.`));
        continue;
      }

      const lastMsg = chat.messages[chat.messages.length - 1];

      console.log(chalk.cyan(`\n💭 Generating response for ${chat.contactName}...`));

      try {
        let result = await pipeline.generateSuggestion(lastMsg.id, context, lastMsg);

        let done = false;
        while (!done) {
          console.log(chalk.green('\n💡 Suggested response:\n'));
          console.log(chalk.white(result.response.content));
          console.log();

          const { action: decision } = await prompt<{ action: string }>([
            {
              type: 'list',
              name: 'action',
              message: 'What do you want to do?',
              choices: [
                { name: 'Send as is', value: 'accept' },
                { name: 'Edit with prompt', value: 'edit-prompt' },
                { name: 'Edit manually', value: 'edit' },
                { name: 'Reject', value: 'reject' },
              ],
            },
          ]);

          if (decision === 'accept') {
            const sentId = await pipeline.acceptSuggestion(result.suggestion.id, lastMsg);
            console.log(chalk.green(`✓ Response sent! (id: ${sentId})`));
            done = true;
          } else if (decision === 'edit-prompt') {
            const { editPrompt } = await prompt<{ editPrompt: string }>([
              { type: 'input', name: 'editPrompt', message: 'Describe the change:' },
            ]);
            if (editPrompt.trim()) {
              console.log(chalk.cyan('🔄 Regenerating...'));
              result = await pipeline.regenerateWithPrompt(
                result.suggestion.id,
                editPrompt,
                lastMsg,
              );
            }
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
              const sentId = await pipeline.editAndSend(result.suggestion.id, edited, lastMsg);
              console.log(chalk.green(`✓ Edited response sent! (id: ${sentId})`));
              done = true;
            }
          } else {
            await pipeline.rejectSuggestion(result.suggestion.id);
            console.log(chalk.yellow('✗ Response rejected'));
            done = true;
          }
        }

        chats.splice(chats.indexOf(chat), 1);
      } catch (err) {
        console.error(chalk.red(`Error: ${err instanceof Error ? err.message : err}`));
      }
      continue;
    }

    if (trimmed) {
      console.log(chalk.dim('Unknown command. Type /help for available commands.'));
    }
  }
}
