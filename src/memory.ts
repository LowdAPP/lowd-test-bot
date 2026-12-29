import { DatabaseSync } from 'node:sqlite';
import { redactKeys } from './status.ts';

export type Scope = 'grupo' | 'privado';
type Kind = 'conversa' | 'aviso' | 'terminal';
type Row = { id: number; kind: Kind; who: string; text: string; at: number };
export type Fact = { id: number; text: string };

const DAYS = 30 * 86_400_000;
const RECENT = 40; // 20 trocas
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const line = ({ at, who, text }: Row) => `[${new Date(at).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}] ${who}: ${text}`;

// Na dúvida não se guarda: uma palavra-passe solta, ao lado de um email, não tem nada que a denuncie.
export const sensitive = (text: string) => /credencia|credential|password|passwd|palavras?[- ]?passe|senha|(?<!\p{L})pin(?!\p{L})|api[ _-]?key|[\w.+-]+@[\w-]+\.\w/iu.test(text) || redactKeys(text) !== text;

export class Memory {
  private db: DatabaseSync;
  private now: () => number;
  constructor(file: string, now = Date.now) {
    this.now = now;
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, scope TEXT NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS messages_scope ON messages (scope, kind, id);
      CREATE TABLE IF NOT EXISTS facts (id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL);`);
    this.purge();
  }
  private purge() { this.db.prepare('DELETE FROM messages WHERE at < ?').run(this.now() - DAYS); }

  private add(scope: Scope, kind: Kind, who: string, text: string, at = this.now()) {
    this.purge();
    this.db.prepare('INSERT INTO messages (scope, kind, who, text, at) VALUES (?, ?, ?, ?, ?)').run(scope, kind, who, text.trim().slice(0, 4000), at);
  }

  // Uma troca é avaliada em conjunto: a pergunta pode denunciar que a resposta traz credenciais.
  exchange(scope: Scope, who: string, question: string, answer: string) {
    const hide = sensitive(`${question}\n${answer}`);
    this.add(scope, 'conversa', who, hide ? '(mensagem sobre credenciais, não guardada)' : question);
    this.add(scope, 'conversa', 'Bot', hide ? '(resposta não guardada)' : answer);
  }
  terminal(scope: Scope, question: string, answer: string) {
    this.add(scope, 'terminal', 'Resposta de terminal', sensitive(`${question}\n${answer}`) ? '(trazia credenciais, não guardada: é preciso voltar a perguntar ao terminal)' : answer);
  }
  announced(text: string, at?: number) { this.add('grupo', 'aviso', 'Aviso', text, at); }

  // O privado vê os factos e avisos do grupo; o grupo nunca vê os do privado.
  facts(scope: Scope): Fact[] {
    return this.db.prepare("SELECT id, text FROM facts WHERE scope = 'grupo' OR scope = ? ORDER BY id").all(scope) as Fact[];
  }
  remember(scope: Scope, text: string): number { return Number(this.db.prepare('INSERT INTO facts (scope, text, at) VALUES (?, ?, ?)').run(scope, text, this.now()).lastInsertRowid); }
  forget(scope: Scope, id: number): boolean {
    return this.facts(scope).some(fact => fact.id === id) && this.db.prepare('DELETE FROM facts WHERE id = ?').run(id).changes === 1;
  }

  // O que vai para a IA: factos, avisos, conversa recente e trocas antigas com as mesmas palavras.
  context(scope: Scope, question: string): string {
    this.purge();
    const rows = (this.db.prepare("SELECT id, kind, who, text, at FROM messages WHERE scope = ? AND kind != 'aviso' ORDER BY id DESC").all(scope) as Row[]);
    const notices = (this.db.prepare("SELECT id, kind, who, text, at FROM messages WHERE kind = 'aviso' ORDER BY at DESC LIMIT 10").all() as Row[]).reverse();
    const words = [...new Set(plain(question).match(/[\p{L}\d]{4,}/gu) ?? [])];
    const older = rows.slice(RECENT).map(row => ({ row, score: words.filter(word => plain(row.text).includes(word)).length }))
      .filter(({ score }) => score).toSorted((a, b) => b.score - a.score || b.row.id - a.row.id).slice(0, 8).map(({ row }) => row).toSorted((a, b) => a.id - b.id);
    const short = (list: Row[], max: number) => list.map(row => line({ ...row, text: row.text.slice(0, max) })).join('\n');
    return [
      ['Factos que o dono mandou lembrar', this.facts(scope).map(fact => `- ${fact.text}`).join('\n')],
      ['Avisos e pedidos de teste já enviados ao grupo', short(notices, 900)],
      ['Trocas antigas que podem ter a ver', short(older, 800)],
      ['Conversa anterior contigo', short(rows.slice(0, RECENT).reverse(), 1200) || '(nenhuma)']
    ].filter(([, text]) => text).map(([title, text]) => `${title}:\n${text}`).join('\n\n');
  }

  // Só o dono manda lembrar, esquecer ou mostrar. Devolve null quando não é um destes comandos.
  command(scope: Scope, text: string, owner: boolean): string | null {
    const remember = /^(?:lembra|lembre|memoriza|memorize)(?:-te|-se)?(?:\s+de)?(?:\s+que\s+|\s*:\s*)([\s\S]+)$/i.exec(text)?.[1]?.replace(/\s+/g, ' ').trim();
    const forget = /^esque[cç][ea]r?(?:-te)?\s+(?:d?[oa]\s+)?(?:facto\s+|n[úu]mero\s+)?#?(\d+)[.!]?$/i.exec(text)?.[1];
    const show = /^(?:o que (?:é que )?(?:tu |voc[êe] )?sabes?|mem[óo]ria)[?.!]?$/i.test(text);
    if (!remember && !forget && !show) return null;
    if (!owner) return 'Só o dono do bot pode mexer na minha memória.';
    if (remember) {
      if (remember.length > 300) return 'É demasiado longo para memorizar: o máximo são 300 caracteres.';
      if (sensitive(remember) || /^\d{6,}$/.test(remember)) return '🔒 Não guardo PIN, palavras-passe, chaves nem emails.';
      return `🧠 Guardado como *${this.remember(scope, remember)}*: ${remember}${scope === 'grupo' ? '' : '\n\nFica só na nossa conversa. Para o grupo saber, diz-me lá, marcando-me com @.'}`;
    }
    if (forget) return this.forget(scope, Number(forget)) ? `🗑️ Esqueci o *${forget}*.` : `Não tenho nenhum facto com o número ${forget}.`;
    const facts = this.facts(scope);
    return facts.length ? `🧠 *O que me mandaste lembrar*\n\n${facts.map(fact => `*${fact.id}.* ${fact.text}`).join('\n')}\n\nPara apagar: *esquece o ${facts[0]!.id}*` : 'Ainda não me mandaste lembrar nada. Escreve, por exemplo: *lembra-te que* o Rui testa em iPhone.';
  }
}
