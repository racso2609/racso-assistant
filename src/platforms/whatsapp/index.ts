import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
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
import { retryWithBackoff, errorIncludes } from '../../core/retry.js';

const CONNECT_TIMEOUT_MS = 120_000;
const MAX_RECONNECT_ATTEMPTS = 3;

const RETRYABLE_SEND_MESSAGES = [
  'ECONNRESET',
  'ETIMEDOUT',
  'ENETUNREACH',
  'ECONNREFUSED',
  'timeout',
  'timed out',
  'Target closed',
  'Session closed',
  'Protocol error',
  'Navigation',
  'Browser closed',
  'not opened',
];

function isRetryableSendError(err: unknown): boolean {
  if (err instanceof PlatformError) return false;
  return errorIncludes(err, RETRYABLE_SEND_MESSAGES);
}

function findChromePath(): string | undefined {
  const envPaths = [process.env.PUPPETEER_EXECUTABLE_PATH, process.env.CHROME_PATH];
  for (const p of envPaths) {
    if (p) return p;
  }

  const platform = process.platform;
  const candidates: string[] = [];

  if (platform === 'darwin') {
    const home = homedir();
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/opt/homebrew/bin/chromium',
      '/opt/homebrew/bin/google-chrome',
      '/usr/local/bin/chromium',
      '/usr/local/bin/google-chrome',
      join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    );
  } else if (platform === 'linux') {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
      '/opt/google/chrome/chrome',
    );
  } else if (platform === 'win32') {
    const pf = process.env['PROGRAMFILES'] || 'C:\\Program Files';
    const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const localAppData = process.env['LOCALAPPDATA'];
    candidates.push(
      join(pf, 'Google/Chrome/Application/chrome.exe'),
      join(pf86, 'Google/Chrome/Application/chrome.exe'),
      join(pf, 'Microsoft/Edge/Application/msedge.exe'),
      join(pf86, 'Microsoft/Edge/Application/msedge.exe'),
    );
    if (localAppData) {
      candidates.push(join(localAppData, 'Google/Chrome/Application/chrome.exe'));
    }
  }

  return candidates.find((p) => existsSync(p));
}

export class WhatsappPlatform implements IMessagePlatform {
  readonly name = 'whatsapp';
  readonly platformType: PlatformType = 'whatsapp';
  private client: ClientType;
  private readonly sessionPath?: string;
  private status: PlatformStatus = 'disconnected';
  private messageCallback: ((message: IncomingMessage) => void) | null = null;
  private qrResolve: (() => void) | null = null;
  private qrReject: ((err: Error) => void) | null = null;
  private intentionalDisconnect = false;
  private isReconnecting = false;
  private reconnectAttempts = 0;

  constructor(sessionPath?: string) {
    this.sessionPath = sessionPath;
    this.client = this.createClient();
    this.setupListeners();
  }

  private createClient(): ClientType {
    const chromePath = findChromePath();
    const puppeteerOpts: Record<string, any> = {
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    };
    if (chromePath) puppeteerOpts.executablePath = chromePath;

    return new Client({
      authStrategy: new LocalAuth({
        dataPath: this.sessionPath || join(homedir(), '.config', 'message-assistant', 'session'),
      }),
      puppeteer: puppeteerOpts,
    });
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
      this.isReconnecting = false;
      const err = new Error(msg);
      console.error(chalk.red(`✗ Auth failure: ${msg}`));
      if (this.qrReject) this.qrReject(err);
    });

    this.client.on('ready', () => {
      this.status = 'connected';
      this.isReconnecting = false;
      this.reconnectAttempts = 0;
      console.log(chalk.green('✓ WhatsApp connected'));
      if (this.qrResolve) {
        this.qrResolve();
        this.qrResolve = null;
        this.qrReject = null;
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
      if (this.isReconnecting) this.isReconnecting = false;
      console.log(chalk.yellow(`⚠ WhatsApp disconnected: ${reason}`));
      if (this.intentionalDisconnect) return;
      this.scheduleReconnect();
    });
  }

  async connect(): Promise<void> {
    if (this.status === 'connected') return;

    this.status = 'connecting';
    this.intentionalDisconnect = false;

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.qrResolve = null;
        this.qrReject = null;
        reject(new PlatformError('whatsapp', 'Connection timed out'));
      }, CONNECT_TIMEOUT_MS);
      timeout.unref();

      this.qrResolve = () => {
        clearTimeout(timeout);
        this.qrResolve = null;
        this.qrReject = null;
        resolve();
      };
      this.qrReject = (err: Error) => {
        clearTimeout(timeout);
        this.qrResolve = null;
        this.qrReject = null;
        reject(new PlatformError('whatsapp', err.message));
      };

      this.client.initialize().catch((err: unknown) => {
        clearTimeout(timeout);
        this.qrResolve = null;
        this.qrReject = null;
        reject(new PlatformError('whatsapp', err instanceof Error ? err.message : String(err)));
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.intentionalDisconnect || this.isReconnecting) return;
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      console.error(
        chalk.red(
          `✗ WhatsApp reconnect failed after ${MAX_RECONNECT_ATTEMPTS} attempts — run \`ma listen\` again`,
        ),
      );
      return;
    }

    this.isReconnecting = true;
    this.reconnectAttempts++;
    const attempt = this.reconnectAttempts;
    const delayMs = Math.min(10_000 * 2 ** (attempt - 1), 40_000);

    console.log(
      chalk.yellow(
        `↻ Reconnecting to WhatsApp (attempt ${attempt}/${MAX_RECONNECT_ATTEMPTS}) in ${delayMs}ms...`,
      ),
    );

    const timer = setTimeout(() => {
      void this.reconnect();
    }, delayMs);
    timer.unref();
  }

  private async reconnect(): Promise<void> {
    try {
      this.client = this.createClient();
      this.setupListeners();
      this.status = 'connecting';
      await this.client.initialize();
    } catch (err) {
      this.isReconnecting = false;
      console.error(
        chalk.red(`✗ Reconnect attempt failed: ${err instanceof Error ? err.message : err}`),
      );
      this.scheduleReconnect();
    }
  }

  async disconnect(): Promise<void> {
    this.intentionalDisconnect = true;
    this.isReconnecting = false;
    await this.client.destroy();
    this.status = 'disconnected';
  }

  async sendMessage(message: OutgoingMessage): Promise<string> {
    if (this.status !== 'connected') {
      throw new PlatformError('whatsapp', 'Not connected');
    }

    const sent = await retryWithBackoff(
      () => this.client.sendMessage(message.to, message.content),
      {
        maxAttempts: 2,
        baseDelayMs: 750,
        maxDelayMs: 1500,
        isRetryable: isRetryableSendError,
        onRetry: (attempt, err, delayMs) => {
          const reason = err instanceof Error ? err.message : String(err);
          console.log(
            chalk.yellow(`  ↻ WhatsApp send retry ${attempt + 1}/2 in ${delayMs}ms (${reason})`),
          );
        },
      },
    );
    return sent?.id?._serialized || crypto.randomUUID();
  }

  onMessage(callback: (message: IncomingMessage) => void): void {
    this.messageCallback = callback;
  }

  getStatus(): PlatformStatus {
    return this.status;
  }
}
