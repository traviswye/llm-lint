import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

const SYSTEM_ES = `Eres un asistente experto en análisis de ofertas de empleo. Recibirás una descripción de trabajo y deberás extraer las habilidades requeridas, los años de experiencia y el nivel de seniority. Responde únicamente con un objeto JSON válido siguiendo el esquema proporcionado. No incluyas texto fuera del JSON. Si falta información en la descripción, devuelve null para ese campo en lugar de inventar contenido. La calidad y precisión de tu análisis son fundamentales para el éxito del pipeline de evaluación.`;

await client.messages.create({
  model: 'claude-sonnet-4-6',
  max_tokens: 1024,
  system: SYSTEM_ES,
  messages: [{ role: 'user', content: 'Evalúa esta oferta de trabajo.' }],
});
