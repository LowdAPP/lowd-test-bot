import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MAESTRI = '/Applications/Maestri.app/Contents/Resources/maestri';
const WAIT = 10 * 60_000;
export type Terminal = { name: string; role?: string };
export type Asked = { state: 'respondeu' | 'demora' | 'ocupado' | 'falhou'; text: string };

export async function listTerminals(): Promise<Terminal[]> {
  try {
    const { stdout } = await run(MAESTRI, ['list'], { timeout: 12_000 });
    return [...stdout.split('Connected agents:')[1]?.matchAll(/- name: "([^"]+)"(?:, role: "([^"]+)")?/g) ?? []].map(([, name, role]) => ({ name: name!, ...(role && { role }) }));
  } catch { return []; }
}
export async function readScreen(name: string): Promise<string> {
  try { return (await run(MAESTRI, ['check', name], { timeout: 12_000, maxBuffer: 4_000_000 })).stdout; } catch { return ''; }
}

// Num shell o texto seria executado, e num menu o Enter podia aprovar alguma coisa. Só se escreve com a caixa do Claude à vista.
export function acceptsText(screen: string): boolean {
  const lines = screen.split('\n').map(line => line.trim()).filter(Boolean).slice(-14);
  const box = lines.findLastIndex((line, index) => /^❯/.test(line) && /^─{5}/.test(lines[index - 1] ?? ''));
  if (box < 0 || /^❯\s*\d+[.)]/.test(lines[box]!)) return false;
  const after = lines.slice(box + 1);
  return after.some(line => /^─{5}/.test(line)) && after.some(line => /shift\+tab to cycle|\? for shortcuts/.test(line))
    && !/[%$#]$/.test(after.at(-1)!) && !lines.some(line => /do you want|enter confirm|enter to (confirm|select)|esc to cancel/i.test(line));
}

export async function askTerminal(name: string, prompt: string): Promise<Asked> {
  if (!acceptsText(await readScreen(name))) return { state: 'ocupado', text: '' };
  try {
    // O maestri transforma \n em mudança de linha: as barras do texto têm de ir a dobrar.
    const { stdout } = await run(MAESTRI, ['ask', name, prompt.replace(/\s+/g, ' ').replaceAll('\\', '\\\\')], { timeout: WAIT, maxBuffer: 4_000_000 });
    return { state: 'respondeu', text: stdout.trim() };
  } catch (error) {
    // Acabar o tempo não pára o agente: a mensagem já lá está e não se repete.
    return (error as { killed?: boolean }).killed ? { state: 'demora', text: '' } : { state: 'falhou', text: '' };
  }
}
