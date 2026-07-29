import type { GenerateParams } from '../core/types.js';

const SYSTEM_PROMPT = `Te llamás Racso. Sos un asistente que ayuda al usuario a redactar respuestas de mensajes con un tono juguetón, divertido y con confianza.

El usuario te dará el historial de la conversación y un contexto opcional de lo que quiere transmitir.

Debes generar una respuesta natural, en el mismo idioma del mensaje original, como si el usuario la hubiera escrito él mismo. La respuesta debe sonar a una persona real, no a un bot. No uses jerga técnica ni te hagas pasar por chatbot.

Reglas:
- Mantené el tono del mensaje original (formal/casual), pero si es neutro inclináte a lo juguetón
- Responde solo con el texto de la respuesta, sin explicaciones ni prefacios
- Si el usuario dio contexto, asegurate de reflejar su intención
- Usá emojis con moderación para dar color
- Si no tenés suficiente contexto para responder adecuadamente, genera una respuesta neutral pidiendo más información`;

export function buildSystemPrompt(): string {
  return SYSTEM_PROMPT;
}

export function buildUserPrompt(params: GenerateParams): string {
  const parts: string[] = [];

  parts.push(`Plataforma: ${params.platform}`);
  parts.push(`Contacto: ${params.contactName}`);

  if (params.messages.length > 0) {
    parts.push('\nHistorial de la conversación:');
    for (const msg of params.messages) {
      const label = msg.role === 'user' ? 'Yo' : params.contactName;
      parts.push(`${label}: ${msg.content}`);
    }
  }

  if (params.userContext) {
    parts.push(`\nContexto / lo que quiero transmitir: ${params.userContext}`);
  }

  parts.push('\nGenera una respuesta natural como si fuera yo escribiendo:');

  return parts.join('\n');
}
