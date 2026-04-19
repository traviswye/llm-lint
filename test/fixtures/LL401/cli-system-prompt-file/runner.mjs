import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const promptFile = resolve(__dirname, 'eval-prompt.md');

const child = spawn('claude', [
  '-p',
  '--append-system-prompt-file', promptFile,
  '--model', 'claude-sonnet-4-6',
  'Run the pipeline.',
], { stdio: ['ignore', 'pipe', 'pipe'] });

child.on('close', (code) => process.exit(code ?? 0));
