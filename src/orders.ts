import { config } from './config.ts';
import type { Reply } from './format.ts';
import { looksLikePin, type Pin } from './pin.ts';
import { redactKeys } from './status.ts';
import type { Asked, Terminal } from './terminals.ts';

export type Request = { nome: string; mensagem: string; altera: boolean };
export type Deliver = (reply: Reply) => Promise<void>;
type Order = { name: string; text: string; expires: number; deliver: Deliver };
type Tools = {
  pin: Pin;
  list: () => Promise<Terminal[]>;
  ask: (name: string, prompt: string) => Promise<Asked>;
  summarize: (name: string, question: string, answer: string) => Promise<Reply>;
  now?: () => number;
};

export const blocked = (name: string) => config.blockedTerminals.includes(name);
const EXPIRES = 5 * 60_000;
const MAX = 1500;
const word = (list: string) => new RegExp(`(?<!\\p{L})(${list})(?!\\p{L})`, 'iu');
// Segunda rede, além da IA: um verbo de ação pede PIN, mesmo que a IA diga que é só uma pergunta.
const ACTION = word('corrig(e|ir)|corrija|mud(a|ar|e)|alter(a|ar|e)|cri(a|ar|e)|apag(a|ar)|apague|elimin(a|ar|e)|remov(e|er|a)|adicion(a|ar|e)|acrescent(a|ar|e)|insere|inserir|insira|grav(a|ar|e)|edit(a|ar|e)|instal(a|ar|e)|execut(a|ar|e)|correr|corra|reinici(a|ar|e)|public(a|ar)|publique|envi(a|ar|e)|implement(a|ar|e)|avanç(a|ar)|avance|aprov(a|ar|e)|começ(a|ar)|comece|atualiz(a|ar|e)|substitu(i|ir|a)|limp(a|ar|e)|fazer|faça');
const PUBLISH = word('public(a|ar)|publique|deploy');
const PRODUCTION = word('prd|prod|produção|producao|production');
export const mustHavePin = (...texts: string[]) => texts.some(text => ACTION.test(text));

const READ_ONLY = 'É SÓ UMA PERGUNTA: responde com o que já sabes ou lendo. Não alteres ficheiros, código, dados, tarefas nem configurações, e não lances agentes. Se for preciso mudar alguma coisa, diz o quê e não faças.';
const APPROVED = 'O dono aprovou este pedido com o PIN. Faz só o que está escrito, com as regras normais do projeto.';
const ALWAYS = 'Nunca publiques em PRD por causa desta mensagem. Não incluas chaves, tokens nem palavras-passe de produção na resposta. Responde em poucas linhas, porque vai ser lida no telemóvel.';

export class Orders {
  private tools: Tools;
  private pending: Order | null = null;
  private busy = new Set<string>();
  constructor(tools: Tools) { this.tools = tools; }
  private now() { return (this.tools.now ?? Date.now)(); }

  // Corre antes da IA: o PIN nunca lhe chega, nem fica na memória da conversa.
  handle(text: string): Reply | null {
    if (this.pending && this.pending.expires <= this.now()) this.pending = null;
    if (/^cancel(a|ar)[.!]?$/i.test(text.trim()) && this.pending) { this.pending = null; return { text: '❌ Cancelado. Nada foi enviado.' }; }
    if (!looksLikePin(text)) return null;
    const { pin } = this.tools;
    const order = this.pending;
    if (!order) return { text: 'Não há nenhum pedido à espera de PIN. Os pedidos expiram ao fim de 5 minutos.' };
    if (!pin.check(text)) {
      if (pin.state === 'pronto') return { text: '🔒 PIN errado. Tenta outra vez ou escreve *cancelar*.' };
      this.pending = null;
      return { text: '🔒 PIN bloqueado durante 1 hora, depois de 3 tentativas erradas. Nada foi enviado.' };
    }
    this.pending = null;
    return this.start(order, true);
  }

  async request(request: Request, original: string, deliver: Deliver): Promise<Reply> {
    const terminals = await this.tools.list();
    // A IA às vezes copia também a função: "Lupa (API Reviewer)".
    const wanted = request.nome.replace(/^[\s"-]+/, '').toLowerCase();
    const terminal = terminals.find(({ name }) => name.toLowerCase() === wanted.replace(/["\s]+$/, ''))
      ?? terminals.find(({ name, role }) => role && wanted.startsWith(`${name} (${role}`.toLowerCase()));
    const text = request.mensagem.replace(/\s+/g, ' ').trim();
    if (!terminal || blocked(terminal.name)) return { text: `Não posso escrever nesse terminal. Disponíveis:\n${terminals.filter(({ name }) => !blocked(name)).map(({ name }) => `- ${name}`).join('\n') || '(nenhum)'}` };
    if (!text || text.length > MAX) return { text: 'A mensagem está vazia ou é demasiado longa. Diz-me por outras palavras.' };
    const order = { name: terminal.name, text, expires: this.now() + EXPIRES, deliver };
    if (!request.altera && !mustHavePin(original, text)) return this.start(order, false);
    if (PUBLISH.test(`${original} ${text}`) && PRODUCTION.test(`${original} ${text}`)) return { text: '⛔ Publicar em PRD continua a ser só contigo, no terminal. Não enviei nada.' };
    const state = this.tools.pin.state;
    if (state === 'por definir') return { text: '🔐 Isto pode mudar alguma coisa e ainda não há PIN. Define-o no Mac com *npm run pin*. Não enviei nada.' };
    if (state === 'bloqueado') return { text: '🔒 O PIN está bloqueado por tentativas erradas. Tenta mais tarde. Não enviei nada.' };
    this.pending = order;
    return { text: `🔐 *Preciso do PIN*\n\nPara: *${order.name}*\nMensagem: ${text}\n\nResponde só com o PIN, nos próximos 5 minutos, ou escreve *cancelar*.` };
  }

  private start(order: Order, approved: boolean): Reply {
    if (this.busy.has(order.name)) return { text: `⏳ O *${order.name}* ainda está a responder ao pedido anterior. Não enviei este.` };
    this.busy.add(order.name);
    void this.finish(order, approved).catch(error => console.error('falha no pedido ao terminal', String(error))).finally(() => this.busy.delete(order.name));
    return { text: `📨 A enviar ao *${order.name}*:\n${order.text}\n\nMando-te a resposta aqui.` };
  }

  private async finish({ name, text, deliver }: Order, approved: boolean) {
    const { state, text: answer } = await this.tools.ask(name, `[${config.owner}, por WhatsApp] ${approved ? APPROVED : READ_ONLY} ${ALWAYS} ${approved ? 'Pedido' : 'Pergunta'}: ${text}`);
    if (state === 'ocupado') return deliver({ text: `⏸️ O *${name}* não está pronto para receber texto: está fechado, num menu ou à espera de uma aprovação no Mac. Não enviei nada.` });
    if (state === 'demora') return deliver({ text: `⏳ O *${name}* recebeu, mas ainda não acabou ao fim de 10 minutos. Pergunta-me mais tarde como está.` });
    if (state === 'falhou' || !answer) return deliver({ text: `⚠️ Não consegui obter a resposta do *${name}*. Pode ter recebido a mensagem: pergunta-me como está antes de repetir.` });
    const safe = redactKeys(answer).slice(-12_000);
    const reply = await this.tools.summarize(name, text, safe).catch(() => ({ text: safe.slice(-2500) }));
    return deliver({ ...reply, text: `💬 *${name}*\n\n${reply.text}` });
  }
}
