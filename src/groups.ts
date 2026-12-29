type Group = { id?: string; subject?: string; creation?: number };
const normal = (name: string) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

// Guarda os grupos a partir do que o WhatsApp envia. Nunca pede nada: pedir a lista emite `groups.update`,
// e responder a esse evento com outro pedido entra em ciclo.
export class Groups {
  private known = new Map<string, Group>();
  private name: string;
  constructor(name: string) { this.name = name; }

  merge(groups: Group[]) {
    for (const group of groups) if (group.id) this.known.set(group.id, { ...this.known.get(group.id), ...group });
  }
  matches() { return [...this.known.values()].filter(group => group.subject && normal(group.subject) === normal(this.name)); }
  // Dois grupos com o mesmo nome: não adivinhar.
  get id() { const found = this.matches(); return found.length === 1 ? found[0]!.id! : null; }
  // Para o registo local: só nomes parecidos e o grupo mais recente, não a lista toda.
  hints() {
    const all = [...this.known.values()].filter(group => group.subject);
    const newest = all.toSorted((a, b) => (b.creation ?? 0) - (a.creation ?? 0)).slice(0, 1);
    return [...new Set([...all.filter(group => /test/i.test(group.subject!)), ...newest].map(group => group.subject!))];
  }
}
