import chalk from 'chalk';
import type { IMessagePlatform } from '../core/interfaces/IMessagePlatform.js';
import type { IStorage } from '../core/interfaces/IStorage.js';

interface RuntimeResources {
  platform?: IMessagePlatform;
  storage?: IStorage;
}

const FORCE_EXIT_MS = 5000;
const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

let resources: RuntimeResources = {};
let isShuttingDown = false;
let handlersRegistered = false;

export function registerRuntimeResources(next: RuntimeResources): void {
  resources = { ...resources, ...next };
  if (handlersRegistered) return;
  for (const sig of SHUTDOWN_SIGNALS) {
    process.on(sig, () => {
      void shutdownGracefully(sig);
    });
  }
  handlersRegistered = true;
}

export async function shutdownGracefully(reason: string = 'quit'): Promise<never> {
  if (isShuttingDown) {
    process.exit(0);
  }
  isShuttingDown = true;

  const message =
    reason === 'quit' ? '\nDisconnecting...' : `\n${reason} received, shutting down...`;
  console.log(chalk.yellow(message));

  const forceExit = setTimeout(() => {
    console.error(chalk.red('Cleanup timed out, forcing exit'));
    process.exit(1);
  }, FORCE_EXIT_MS);
  forceExit.unref();

  try {
    const ops: Promise<unknown>[] = [];
    if (resources.platform) {
      ops.push(Promise.resolve(resources.platform.disconnect()).catch(() => {}));
    }
    if (resources.storage) {
      ops.push(Promise.resolve(resources.storage.close()).catch(() => {}));
    }
    await Promise.all(ops);
  } finally {
    clearTimeout(forceExit);
    process.exit(0);
  }
}
