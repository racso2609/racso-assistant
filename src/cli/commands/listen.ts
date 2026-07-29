import chalk from 'chalk'
import inquirer from 'inquirer'
import type { IMessagePlatform } from '../../core/interfaces/IMessagePlatform.js'
import type { IAIProvider } from '../../core/interfaces/IAIProvider.js'
import type { IStorage } from '../../core/interfaces/IStorage.js'
import { Pipeline } from '../../pipeline/index.js'

interface PendingMessage {
  storedMsg: any
  timestamp: Date
}

export async function listenCommand(
  platform: IMessagePlatform,
  provider: IAIProvider,
  storage: IStorage
): Promise<void> {
  const pipeline = new Pipeline(platform, provider, storage)
  const pendingMessages = new Map<string, PendingMessage>()
  let msgCounter = 0

  console.log(chalk.bold('\n📡 Starting WhatsApp listener...\n'))

  console.log(chalk.dim('  message callback registered'))

  platform.onMessage(async (msg) => {
    console.log(chalk.dim(`  callback invoked: from=${msg.fromName} content="${msg.content.slice(0, 60)}"`))
    try {
      const stored = await pipeline.handleIncomingMessage(msg)
      msgCounter++
      const label = `${msgCounter}`

      pendingMessages.set(stored.id, { storedMsg: stored, timestamp: new Date() })

      console.log(
        chalk.cyan(`\n[${label}] 📩 ${chalk.bold(msg.fromName)}:`),
        chalk.dim(msg.content.length > 80 ? msg.content.slice(0, 80) + '...' : msg.content)
      )
      console.log(chalk.dim(`  /suggest ${label} to generate a response`))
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

  // Interactive loop
  const prompt = inquirer.createPromptModule()

  // eslint-disable-next-line no-constant-condition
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
      if (pendingMessages.size === 0) {
        console.log(chalk.dim('No pending messages'))
      } else {
        let i = 0
        for (const [id, pm] of pendingMessages) {
          i++
          console.log(
            `  [${i}] ${chalk.bold(pm.storedMsg.contactName)}: ${chalk.dim(pm.storedMsg.content.slice(0, 60))}`
          )
        }
      }
      continue
    }

    const suggestMatch = trimmed.match(/^\/suggest\s+(\d+)(?:\s+--context\s+"(.+?)")?$/)
    if (suggestMatch) {
      const idx = parseInt(suggestMatch[1])
      const context = suggestMatch[2]

      const entries = Array.from(pendingMessages.entries())
      if (idx < 1 || idx > entries.length) {
        console.log(chalk.red(`Invalid id: ${idx}`))
        continue
      }

      const [msgId, pm] = entries[idx - 1]
      console.log(chalk.cyan(`\n💭 Generating response for ${pm.storedMsg.contactName}...`))

      try {
        const result = await pipeline.generateSuggestion(msgId, context)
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
          await pipeline.acceptSuggestion(result.suggestion.id)
          console.log(chalk.green('✓ Response sent!'))
          pendingMessages.delete(msgId)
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
            await pipeline.editAndSend(result.suggestion.id, edited)
            console.log(chalk.green('✓ Edited response sent!'))
          }
          pendingMessages.delete(msgId)
        } else {
          await pipeline.rejectSuggestion(result.suggestion.id)
          console.log(chalk.yellow('✗ Response rejected'))
          pendingMessages.delete(msgId)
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
