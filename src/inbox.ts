import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export { APPS } from './config.ts';
export type App = string;
export type Kind = 'bug' | 'ideia';
export type Item = { number: number; messageId: string; kind: Kind; app: App; text: string; author: string; createdAt: string; status: 'por aprovar' };

// Pedidos vindos do grupo. Ficam "por aprovar": nada daqui entra sozinho no backlog dos projetos.
export class Inbox {
  file: string;
  constructor(file: string) { this.file = file; }

  list(): Item[] {
    return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : [];
  }

  add(entry: Omit<Item, 'number' | 'createdAt' | 'status'>): Item {
    const items = this.list();
    const known = items.find(item => item.messageId === entry.messageId);
    if (known) return known;
    const item: Item = { number: (items.at(-1)?.number ?? 0) + 1, ...entry, createdAt: new Date().toISOString(), status: 'por aprovar' };
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, JSON.stringify([...items, item], null, 2));
    renameSync(`${this.file}.tmp`, this.file);
    return item;
  }
}
