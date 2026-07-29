import chalk from 'chalk'
import inquirer from 'inquirer'
import type { IMessagePlatform } from '../../core/interfaces/IMessagePlatform.js'
import type { IAIProvider } from '../../core/interfaces/IAIProvider.js'
import type { IStorage } from '../../core/interfaces/IStorage.js'
import type { StoredMessage } from '../../core/types.js'
import { Pipeline } from '../../pipeline/index.js'

interface PendingEntry {
  index: number
  msgId: string
  storedMsg: StoredMessage
  timestamp: Date
}

export async function listenCommand(
  platform: IMessagePlatform,
  provider: IAIProvider,
  storage: IStorage
): Promise<void> {
  const pipeline = new Pipeline(platform, provider, storage)
  const pending: PendingEntry[] = []
  let msgCounter = 0

  console.log(chalk.bold('\n📡 Starting WhatsApp listener...\n'))

  platform.onMessage(async (msg) => {
    console.log(chalk.dim(`  callback invoked: from="${msg.fromName}" id="${msg.id}" content="${msg.content.slice(0, 60)}"`))
    try {
      const stored = await pipeline.handleIncomingMessage(msg)
      msgCounter++
      console.log(chalk.dim(`  stored.id="${stored.id}" counter=${msgCounter}`))

      pending.push({
        index: msgCounter,
        msgId: stored.id,
        storedMsg: stored,
        timestamp: new Date(),
      })

      console.log(
        chalk.cyan(`\n[${msgCounter}] 📩 ${chalk.bold(msg.fromName)}:`),
        chalk.dim(msg.content.length > 80 ? msg.content.slice(0, 80) + '...' : msg.content)
      )
      console.log(chalk.dim(`  /suggest ${msgCounter} to generate a response`))
    } catch (err) {
      console.error(chalk.red('Error handling message:'), err)
    }
  })

  try {
    await platform.connect()
  } catch (err) {
    console.error(chalk.red('Failed to connect:'), err)
    process.exit(1)
  }

  console.log(chalk.green('\n✓ Listening for messages. Type /help for commands.\n'))

  const prompt = inquirer.createPromptModule()

  while (true) {
    const { action } = await prompt<{ action: string }>([
      {
        type: 'input',
        name: 'action',
        message: 'ma>',
        prefix: '',
      },
    ])

    const trimmed = action.trim()

    if (trimmed === '/quit' || trimmed === '/exit') {
      console.log(chalk.yellow('\nDisconnecting...'))
      await platform.disconnect()
      await storage.close()
      process.exit(0)
    }

    if (trimmed === '/help') {
      console.log(chalk.bold('\nCommands:'))
      console.log('  /suggest <id> [--context "..."]  Generate a response')
      console.log('  /list                              Show pending messages')
      console.log('  /help                              Show this help')
      console.log('  /quit                              Disconnect and exit')
      continue
    }

    if (trimmed === '/list') {
      if (pending.length === 0) {
        console.log(chalk.dim('No pending messages'))
      } else {
        for (const entry of pending) {
          console.log(
            `  [${entry.index}] ${chalk.bold(entry.storedMsg.contactName)}: ${chalk.dim(entry.storedMsg.content.slice(0, 60))}`
          )
        }
      }
      continue
    }

    const suggestMatch = trimmed.match(/^\/suggest\s+(\d+)(?:\s+--context\s+"(.+?)")?$/)
    if (suggestMatch) {
      const idx = parseInt(suggestMatch[1])
      const context = suggestMatch[2]

      const entry = pending.find((e) => e.index === idx)
      if (!entry) {
        console.log(chalk.red(`Invalid id: ${idx}. Use /list to see available messages.`))
        continue
      }

      console.log(chalk.dim(`  msgId="${entry.msgId}" len=${pending.length} entries`))
      console.log(chalk.cyan(`\n💭 Generating response for ${entry.storedMsg.contactName}...`))

      try {
        const result = await pipeline.generateSuggestion(entry.msgId, context, entry.storedMsg)
        console.log(chalk.green('\n💡 Suggested response:\n'))
        console.log(chalk.white(result.response.content))
        console.log()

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
        ])

        if (decision === 'accept') {
          const sentId = await pipeline.acceptSuggestion(result.suggestion.id, entry.storedMsg)
          console.log(chalk.green(`✓ Response sent! (id: ${sentId})`))
        } else if (decision === 'edit') {
          const { edited } = await prompt<{ edited: string }>([
            {
              type: 'editor',
              name: 'edited',
              message: 'Edit the response:',
              default: result.response.content,
            },
          ])
          if (edited.trim()) {
            const sentId = await pipeline.editAndSend(result.suggestion.id, edited, entry.storedMsg)
            console.log(chalk.green(`✓ Edited response sent! (id: ${sentId})`))
          }
        } else {
          await pipeline.rejectSuggestion(result.suggestion.id)
          console.log(chalk.yellow('✗ Response rejected'))
        }
      } catch (err) {
        console.error(chalk.red(`Error: ${err instanceof Error ? err.message : err}`))
      }
      continue
    }

    if (trimmed) {
      console.log(chalk.dim('Unknown command. Type /help for available commands.'))
    }
  }
}
