import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

declare const fetchUserProfile: () => string;

const dynamic = fetchUserProfile();

await client.messages.create({
  model: 'claude-sonnet-4-6',
  max_tokens: 1024,
  system: `Short preamble. ${dynamic}`,
  messages: [{ role: 'user', content: 'hi' }],
});
