import OpenAI from 'openai';

const client = new OpenAI();

const SYSTEM_ES = `Eres un asistente experto en análisis de ofertas de empleo. Recibirás una descripción de trabajo y deberás extraer las habilidades requeridas, los años de experiencia y el nivel de seniority. Responde únicamente con un objeto JSON válido siguiendo el esquema proporcionado. No incluyas texto fuera del JSON. Si falta información en la descripción, devuelve null para ese campo en lugar de inventar contenido.`;

await client.chat.completions.create({
  model: 'gpt-4',
  messages: [
    { role: 'system', content: SYSTEM_ES },
    { role: 'user', content: 'Evalúa esta oferta.' },
  ],
});
