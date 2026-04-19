import { spawn } from 'node:child_process';

const userPrompt = 'Procesa esta oferta de empleo. Ejecuta el pipeline completo: evaluación A-F más report markdown más PDF más tracker line.';

const child = spawn('claude', [
  '-p',
  '--dangerously-skip-permissions',
  '--model', 'claude-sonnet-4-6',
  userPrompt,
], { stdio: ['ignore', 'pipe', 'pipe'] });

child.on('close', (code) => process.exit(code ?? 0));
