import sharp from 'sharp';

export const STATES = ['feito', 'em_curso', 'espera', 'ponto', 'passo'] as const;
export type State = (typeof STATES)[number];
export type Section = { titulo: string; itens: { estado: State; texto: string }[] };
export type Reply = { text: string; image?: Buffer };

const MARK: Record<State, string> = { feito: '✅', em_curso: '🔧', espera: '⏳', ponto: '-', passo: '' };
const ORDER: Record<State, number> = { feito: 0, em_curso: 1, espera: 2, ponto: 3, passo: 3 };
const LABEL = { feito: 'Feito', em_curso: 'Em curso', espera: 'À espera' };
const COLOR: Record<State, string> = { feito: '#1f9d55', em_curso: '#2f6fed', espera: '#d9822b', ponto: '#6b7280', passo: '#6b7280' };
const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const sorted = (section: Section) => section.itens.filter(item => clean(item.texto)).toSorted((a, b) => ORDER[a.estado] - ORDER[b.estado]);

// O WhatsApp não tem títulos nem tabelas: negrito, uma linha por item e uma linha vazia entre blocos.
export function toWhatsApp(intro: string, sections: Section[]): string {
  const blocks = sections.map(section => {
    let step = 0;
    const lines = sorted(section).map(item => `${item.estado === 'passo' ? `${++step}.` : MARK[item.estado]} ${clean(item.texto)}`);
    return lines.length ? `*${clean(section.titulo).replaceAll('*', '')}*\n${lines.join('\n')}` : '';
  });
  return [intro.trim(), ...blocks].filter(Boolean).join('\n\n');
}

const escape = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
function wrap(text: string, max: number): string[] {
  const lines = [''];
  for (const word of clean(text).replaceAll('*', '').split(' ').flatMap(part => part.match(new RegExp(`.{1,${max}}`, 'gu')) ?? [])) {
    if (lines.at(-1) && `${lines.at(-1)} ${word}`.length > max) lines.push(word);
    else lines[lines.length - 1] = `${lines.at(-1)} ${word}`.trim();
  }
  return lines;
}

// Quadro para ler no telemóvel: um cartão por app, com uma cor por estado.
export async function toImage(sections: Section[]): Promise<Buffer> {
  const out: string[] = [];
  const text = (x: number, y: number, size: number, weight: number, fill: string, value: string) => out.push(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}">${escape(value)}</text>`);
  let y = 84;
  text(48, y, 46, 700, '#111827', `Ponto de situação · ${new Date().toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' })}`);
  y += 52;
  Object.entries(LABEL).forEach(([state, label], index) => {
    out.push(`<circle cx="${60 + index * 230}" cy="${y - 10}" r="12" fill="${COLOR[state as State]}"/>`);
    text(84 + index * 230, y, 28, 500, '#4b5563', label);
  });
  y += 36;
  for (const section of sections) {
    const items = sorted(section).map(item => ({ ...item, lines: wrap(item.texto, 54) }));
    if (!items.length) continue;
    const height = 96 + items.reduce((sum, item) => sum + item.lines.length * 42 + 18, 0);
    out.push(`<rect x="32" y="${y}" width="1016" height="${height}" rx="28" fill="#ffffff" stroke="#e5e7eb" stroke-width="2"/>`);
    text(64, y + 60, 38, 700, '#111827', clean(section.titulo).replaceAll('*', ''));
    let line = y + 114;
    for (const item of items) {
      out.push(`<circle cx="78" cy="${line - 11}" r="12" fill="${COLOR[item.estado]}"/>`);
      for (const part of item.lines) { text(108, line, 32, 400, '#1f2937', part); line += 42; }
      line += 18;
    }
    y += height + 24;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${y + 16}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif"><rect width="100%" height="100%" fill="#f3f4f6"/>${out.join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
