import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

function runClaude(promptFile, userPrompt, logPath, model) {
  return new Promise((resolvePromise, rejectPromise) => {
    const claudeArgs = [
      '-p',
      '--dangerously-skip-permissions',
      '--append-system-prompt-file',
      promptFile,
    ];
    if (model) claudeArgs.push('--model', model);
    claudeArgs.push(userPrompt);

    const child = spawn('claude', claudeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.on('data', (c) => { stdout += c.toString(); });
    child.on('close', (code) => {
      writeFileSync(logPath, stdout, 'utf-8');
      if (code !== 0) rejectPromise(new Error(`claude exited ${code}`));
      else resolvePromise({ stdout });
    });
  });
}

async function processJob(jobFile, promptPath, logPath, model) {
  const userPrompt = [
    'Procesa esta oferta de empleo. Ejecuta el pipeline completo.',
    `archivo: ${jobFile}`,
    'Genera el reporte final con puntuación, archetype y keywords extraídas.',
    'Responde únicamente con un objeto JSON válido, sin texto adicional.',
  ].join(' ');

  return runClaude(promptPath, userPrompt, logPath, model);
}

await processJob('data/job-001.json', 'prompts/eval.md', 'logs/job-001.log', 'claude-sonnet-4-6');
