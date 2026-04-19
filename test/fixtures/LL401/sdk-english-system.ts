import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

const SYSTEM_EN = `You are an expert job-description analyst. You receive a job posting and extract the required skills, years of experience, and seniority level. Respond only with a valid JSON object matching the provided schema. Do not include text outside the JSON envelope. If information is missing from the posting, return null for that field rather than inventing content. The quality and precision of your analysis is fundamental to the success of the evaluation pipeline.`;

await client.messages.create({
  model: 'claude-sonnet-4-6',
  max_tokens: 1024,
  system: SYSTEM_EN,
  messages: [{ role: 'user', content: 'Evaluate this job posting.' }],
});
