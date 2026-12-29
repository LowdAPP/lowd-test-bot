import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import QRCode from 'qrcode';
import { config } from './config.ts';
import { APPS, Inbox } from './inbox.ts';
import { transcribe } from './audio.ts';
import { Assistant, askClaude, summarize } from './assistant.ts';
import { Memory } from './memory.ts';
import { Orders, blocked } from './orders.ts';
import { Pin, looksLikePin } from './pin.ts';
import { People } from './people.ts';
import { replyTo } from './reply.ts';
import { status } from './status.ts';
import { askTerminal, listTerminals } from './terminals.ts';
import { WhatsApp } from './whatsapp.ts';

const MAX = 200;
const port = Number(process.env.PORT ?? 4791);
const groupName = process.env.GROUP_NAME?.trim();
if (!groupName) throw new Error('Falta GROUP_NAME no .env');
const tester = process.env.TESTER?.trim() || 'pessoal';
process.umask(0o077); // a sessão dá acesso à conta de WhatsApp
mkdirSync('data', { recursive: true });
const inbox = new Inbox('data/pedidos.json');
const memory = new Memory('data/memoria.db');
// Quem pode perguntar pelos desenvolvimentos: o identificador, não o nome, que qualquer pessoa pode mudar.
const ownerId = process.env.OWNER_ID?.trim() ?? '';
// Duas conversas separadas: o que se diz em privado não pode aparecer no grupo.
const assistant = new Assistant(inbox, askClaude, 30, async message => message.owner ? status(false) : null, null, memory, 'grupo');
const personal = new Assistant(inbox, askClaude, 30, async () => status(true), {
  orders: new Orders({ pin: new Pin('data/pin.json'), list: listTerminals, ask: askTerminal, summarize: (name, question, answer) => summarize(askClaude, name, question, answer) }),
  names: async () => (await listTerminals()).filter(({ name }) => !blocked(name)).map(({ name, role }) => `- ${name}${role ? ` (${role})` : ''}`).join('\n'),
  // A resposta volta à conversa privada de onde veio a pergunta, nunca ao grupo.
  deliver: message => reply => whatsapp.deliver(message.chat!, reply)
}, memory, 'privado');
const text = (reply: string | null) => reply ? { text: reply } : null;
const whatsapp = new WhatsApp({ sessionDir: 'data/sessao', groupName, people: new People('data/pessoas.json'), ownerId, transcribe: async audio => transcribe(audio, (await listTerminals()).map(({ name }) => name)), onMessage: async message => message.isPrivate ? personal.answer(message) : message.owner && looksLikePin(message.text.replace(/@\d+/g, '')) ? text('🔒 Se isto era o PIN, muda-o já no Mac com *npm run pin* e apaga a mensagem. O PIN só se usa na conversa privada.') : message.mentioned ? assistant.answer(message) : text(replyTo(message, inbox)) });

const server = createServer(async (request, response) => {
  const end = (status: number, body: string, type = 'text/plain') => response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
  try {
    if (request.headers.host !== `127.0.0.1:${port}`) return end(403, 'proibido');
    if (request.method === 'GET' && request.url === '/') {
      const qr = whatsapp.qr ? await QRCode.toString(whatsapp.qr, { type: 'svg', width: 360 }) : '';
      return end(200, `<!doctype html><meta http-equiv="refresh" content="5"><title>Bot de testes</title><body style="font:18px system-ui;text-align:center;padding:40px;background:#fff;color:#111"><h1>${whatsapp.state}</h1>${qr}${qr ? '<p>WhatsApp do número de testes → Dispositivos ligados → Ligar dispositivo</p>' : ''}`, 'text/html');
    }
    if (request.method === 'POST' && request.url === '/announce') {
      if (request.headers['content-type'] !== 'application/json') return end(415, 'só JSON');
      let raw = '';
      for await (const chunk of request) { raw += chunk; if (raw.length > 10_000) return end(413, 'demasiado grande'); }
      const { app, text, request: isRequest } = JSON.parse(raw);
      if (!APPS.includes(app) || typeof text !== 'string' || !text.trim()) return end(400, `Indica a app (${APPS.join(', ')}) e o texto`);
      // Pedido do dono a quem testa: pode ter passos, por isso é maior e guarda as linhas.
      if (isRequest === true) {
        if (text.length > 900) return end(400, `Texto com ${text.length} caracteres; o máximo é 900.`);
        const marked = await whatsapp.announce(`🧪 *${config.apps[app]!.name}: pedido de teste*\n\n${text.trim()}\n`, tester);
        memory.announced(`${config.apps[app]!.name}, pedido de teste: ${text.trim()}`);
        return end(200, marked ? `enviado, com @${tester}` : `enviado, sem marcação: ${tester} ainda não escreveu no grupo`);
      }
      const short = text.trim().replace(/\s+/g, ' ');
      if (short.length > MAX) return end(400, `Texto com ${short.length} caracteres; o máximo é ${MAX}. Diz só o que há para testar.`);
      const marked = await whatsapp.announce(`🚀 *${config.apps[app]!.name}*: ${short}`, tester);
      memory.announced(`${config.apps[app]!.name}, publicado: ${short}`);
      return end(200, marked ? `enviado, com @${tester}` : `enviado, sem marcação: ${tester} ainda não escreveu no grupo`);
    }
    end(404, 'não existe');
  } catch (error) { end(500, error instanceof Error ? error.message : 'erro'); }
});
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
await whatsapp.connect();
