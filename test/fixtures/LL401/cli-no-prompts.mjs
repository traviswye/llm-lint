import { spawn } from 'node:child_process';

const child = spawn('claude', ['--help'], { stdio: 'inherit' });
child.on('close', (code) => process.exit(code ?? 0));
