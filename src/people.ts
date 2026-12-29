import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const normal = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

// Quem escreveu no grupo: identificador do WhatsApp → nome do perfil. Serve só para marcar com @.
export class People {
  file: string;
  constructor(file: string) { this.file = file; }

  private all(): Record<string, string> { return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {}; }

  learn(participant: string, name: string) {
    const id = participant.replace(/:\d+@/, '@');
    const people = this.all();
    if (people[id] === name) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify({ ...people, [id]: name }, null, 2));
  }

  // Pelo primeiro nome. Com dois iguais não marca ninguém, para não chamar a pessoa errada.
  find(name: string): string | null {
    const found = Object.entries(this.all()).filter(([, known]) => normal(known).split(/\s+/)[0] === normal(name));
    return found.length === 1 ? found[0]![0] : null;
  }
}
