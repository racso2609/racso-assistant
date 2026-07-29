import chalk from 'chalk';
import { runWizard } from '../../config/wizard.js';

export async function configCommand(): Promise<void> {
  try {
    await runWizard();
  } catch (err) {
    console.error(chalk.red(`Config error: ${err instanceof Error ? err.message : err}`));
    process.exit(1);
  }
}
