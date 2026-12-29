import { APPS, type App, type Inbox, type Kind } from './inbox.ts';

export const HELP = [
  'Olá! Sou o bot de testes. Escrevam assim:',
  '',
  `🐞 *bug ${APPS[0]}:* o botão pagar não abre`,
  `💡 *ideia ${APPS.at(-1)}:* exportar clientes`,
  '📋 *lista*: ver os últimos pedidos',
  '',
  `Apps: ${APPS.join(', ')}`,
  'Também me podem marcar com @ e escrever à vontade.'
].join('\n');

export type Incoming = { id: string; text: string; author: string; mentioned?: boolean; owner?: boolean; isPrivate?: boolean; attachment?: boolean; chat?: string; voice?: boolean };

// Devolve a resposta, ou null quando a mensagem é conversa normal do grupo.
export function replyTo(message: Incoming, inbox: Inbox): string | null {
  const text = message.text.trim();
  if (/^ajuda[.!?]?$/i.test(text)) return HELP;
  if (/^lista[.!?]?$/i.test(text)) {
    const items = inbox.list().slice(-10);
    return items.length ? `*Últimos pedidos*\n\n${items.map(item => `${item.kind === 'bug' ? '🐞' : '💡'} *#${item.number}* ${item.app}: ${item.text.replace(/\s+/g, ' ').slice(0, 120)}`).join('\n')}` : 'Ainda não há pedidos.';
  }
  const match = /^(bug|ideia)(?:\s+([^\s:]+))?\s*:\s*([\s\S]*)$/i.exec(text);
  if (!match) return null;
  const kind = match[1]!.toLowerCase() as Kind;
  const app = match[2]?.toLowerCase();
  const description = match[3]!.trim();
  if (!APPS.includes(app as App)) return `De que app? Escreve, por exemplo: *${kind} ${APPS[0]}:* e a descrição.\nApps: ${APPS.join(', ')}`;
  if (!description) return `Falta a descrição. Exemplo: *${kind} ${app}:* o que aconteceu`;
  const item = inbox.add({ messageId: message.id, kind, app: app as App, text: description, author: message.author });
  return `📌 Registado como *#${item.number}* (${kind}, ${app}). Fica por aprovar pela equipa.`;
}
