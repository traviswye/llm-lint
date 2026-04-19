import { spawn } from 'node:child_process';

const userPrompt = 'Process this job offer. Run the full pipeline: evaluation A-F plus report markdown plus PDF plus tracker line. Respond in Spanish only if the job posting itself is in Spanish.';

const child = spawn('claude', [
  '-p',
  '--dangerously-skip-permissions',
  '--model', 'claude-sonnet-4-6',
  userPrompt,
], { stdio: ['ignore', 'pipe', 'pipe'] });

child.on('close', (code) => process.exit(code ?? 0));
