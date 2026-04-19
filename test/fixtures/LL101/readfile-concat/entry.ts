import Anthropic from '@anthropic-ai/sdk';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const client = new Anthropic();

const HEADER = 'System context follows.\n\n';
const BODY = readFileSync(path.join(__dirname, 'prompt.md'), 'utf8');
const FOOTER = '\n\nRespond in JSON only.';

const SYSTEM = HEADER + BODY + FOOTER;

await client.messages.create({
  model: 'claude-sonnet-4-6',
  max_tokens: 1024,
  system: SYSTEM,
  messages: [{ role: 'user', content: 'hi' }],
});
