import crypto from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import WhatsAppWeb from 'whatsapp-web.js';
type ClientType = InstanceType<typeof WhatsAppWeb.Client>;
const { Client, LocalAuth } = WhatsAppWeb;
import QRCode from 'qrcode';
import chalk from 'chalk';
import type { IMessagePlatform } from '../../core/interfaces/IMessagePlatform.js';
import type {
  PlatformType,
  PlatformStatus,
  IncomingMessage,
  OutgoingMessage,
} from '../../core/types.js';
import { PlatformError } from '../../core/errors.js';

function findChromePath(): string | undefined {
  const paths = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    '/Users/racso/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  ];
  for (const p of paths) {
    if (p) return p;
  }
}

export class WhatsappPlatform implements IMessagePlatform {
  readonly name = 'whatsapp';
  readonly platformType: PlatformType = 'whatsapp';
  private client: ClientType;
  private status: PlatformStatus = 'disconnected';
  private messageCallback: ((message: IncomingMessage) => void) | null = null;
  private qrResolve: (() => void) | null = null;

  constructor(sessionPath?: string) {
    const chromePath = findChromePath();
    const puppeteerOpts: Record<string, any> = {
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    };
    if (chromePath) puppeteerOpts.executablePath = chromePath;

    this.client = new Client({
      authStrategy: new LocalAuth({
        dataPath: sessionPath || join(homedir(), '.config', 'message-assistant', 'session'),
      }),
      puppeteer: puppeteerOpts,
    });

    this.setupListeners();
  }

  private setupListeners(): void {
    this.client.on('qr', async (qr: string) => {
      this.status = 'connecting';
      console.log(chalk.yellow('\n📱 Scan the QR code with WhatsApp:\n'));
      try {
        console.log(await QRCode.toString(qr, { type: 'terminal', small: true }));
      } catch {
        console.log(qr);
      }
      console.log(chalk.dim('Waiting for QR scan...'));
    });

    this.client.on('authenticated', () => {
      console.log(chalk.green('✓ WhatsApp authenticated'));
    });

    this.client.on('auth_failure', (msg: string) => {
      this.status = 'error';
      console.error(chalk.red(`✗ Auth failure: ${msg}`));
    });

    this.client.on('ready', () => {
      this.status = 'connected';
      console.log(chalk.green('✓ WhatsApp connected'));
      if (this.qrResolve) {
        this.qrResolve();
        this.qrResolve = null;
      }
    });

    const processMessage = async (msg: any, source: string) => {
      console.log(
        chalk.dim(
          `[${source}] type=${msg.type} fromMe=${msg.fromMe} from=${msg.from} body="${(msg.body || '').slice(0, 60)}"`,
        ),
      );

      if (msg.fromMe || !this.messageCallback) {
        console.log(
          chalk.dim(`  → filtered: fromMe=${msg.fromMe} hasCallback=${!!this.messageCallback}`),
        );
        return;
      }

      if (msg.type !== 'chat' && msg.type !== 'conversation' && msg.type !== 'text') {
        console.log(chalk.dim(`  → skipped (type: ${msg.type})`));
        return;
      }

      if (msg.from.endsWith('@broadcast')) {
        console.log(chalk.dim(`  → skipped (broadcast)`));
        return;
      }

      let contactName = msg.from;
      try {
        const contact = await msg.getContact();
        contactName = contact.name || contact.pushname || msg.from;
      } catch (e) {
        console.log(chalk.dim(`  → getContact() failed: ${e}, using raw from`));
      }

      this.messageCallback({
        id: msg.id?._serialized || crypto.randomUUID(),
        platform: 'whatsapp',
        from: msg.from,
        fromName: contactName,
        content: msg.body || '',
        timestamp: new Date((msg.timestamp || Date.now() / 1000) * 1000),
        conversationId: msg.from,
      });
    };

    this.client.on('message', async (msg: any) => processMessage(msg, 'message'));
    this.client.on('message_create', async (msg: any) => processMessage(msg, 'msg_create'));

    this.client.on('disconnected', (reason: string) => {
      this.status = 'disconnected';
      console.log(chalk.yellow(`⚠ WhatsApp disconnected: ${reason}`));
    });
  }

  async connect(): Promise<void> {
    if (this.status === 'connected') return;

    this.status = 'connecting';

    await new Promise<void>((resolve, reject) => {
      this.qrResolve = resolve;
      this.client.on('ready', () => resolve());
      this.client.on('auth_failure', (msg: string) => reject(new PlatformError('whatsapp', msg)));

      this.client.initialize().catch(reject);
    });
  }

  async disconnect(): Promise<void> {
    await this.client.destroy();
    this.status = 'disconnected';
  }

  async sendMessage(message: OutgoingMessage): Promise<string> {
    if (this.status !== 'connected') {
      throw new PlatformError('whatsapp', 'Not connected');
    }

    const sent = await this.client.sendMessage(message.to, message.content);
    return sent?.id?._serialized || crypto.randomUUID();
  }

  onMessage(callback: (message: IncomingMessage) => void): void {
    this.messageCallback = callback;
  }

  getStatus(): PlatformStatus {
    return this.status;
  }
}
