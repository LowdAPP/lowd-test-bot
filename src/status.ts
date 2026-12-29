import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { promisify } from 'node:util';
import { config } from './config.ts';
import { listTerminals, readScreen } from './terminals.ts';

const run = promisify(execFile);
const PROJECTS = config.projectsDir;
const read = async (file: string, args: string[]) => {
  try { return (await run(file, args, { timeout: 12_000, maxBuffer: 4_000_000 })).stdout; } catch { return ''; }
};

export const isSecurity = (line: string) => /\bsec\b|sec-?\d|seguran|security|vulnerab|credencia|credential|token|secret|segredo|password|senha/i.test(line);
// Chaves e tokens nunca saem do Mac, nem na conversa privada.
export const redactKeys = (text: string) => text
  .replace(/\b(sk|pk|rk|whsec|ghp|gho|github_pat|glpat|EAA|xox[abp])[-_A-Za-z0-9]{12,}/g, '[oculto]')
  .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[oculto]')
  .replace(/(\w+:\/\/[^\s:/@]+:)[^\s@]+@/g, '$1[oculto]@');
export const redact = (text: string) => redactKeys(text)
  .replace(/((?:token|secret|password|senha|api[_-]?key)["']?\s*[=:]\s*)\S+/gi, '$1[oculto]')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
  .replace(/\+?\d[\d ]{8,}\d/g, '[número]');

async function commits(isPrivate: boolean) {
  const parts = await Promise.all(Object.entries(config.repos).flatMap(([app, repos]) => repos.map(async repo => {
    const log = await read('git', ['-C', `${PROJECTS}/${repo}`, 'log', 'main', '--since=7 days ago', '-25', '--format=%ad %s', '--date=format:%d/%m %H:%M']);
    const lines = log.split('\n').filter(line => line && (isPrivate || !isSecurity(line)));
    return `## ${app} (${repo}), entrou no main nos últimos 7 dias:\n${lines.join('\n') || '(nada)'}`;
  })));
  return parts.join('\n\n');
}

function lastProduction() {
  const backups = config.productionBackups;
  if (!backups) return '';
  try {
    const last = readdirSync(`${PROJECTS}/${backups.dir}`).filter(name => /^production-\d{8}-\d{4}-before-/.test(name)).sort().at(-1);
    const [, day, time, sha] = /^production-(\d{8})-(\d{4})-before-(\w+)/.exec(last ?? '') ?? [];
    return day ? `Última publicação de ${backups.app} em PRD iniciada (não prova que acabou): ${day.slice(6)}/${day.slice(4, 6)} ${time!.slice(0, 2)}:${time!.slice(2)}, commit ${sha}.` : '';
  } catch { return ''; }
}

// Só lê o que está no ecrã de cada terminal ligado; nunca lhes escreve.
async function screens() {
  const parts = await Promise.all((await listTerminals()).map(async ({ name, role }) => {
    const screen = await readScreen(name);
    const text = screen.split('\n').map(line => line.trimEnd().slice(0, 400)).filter(line => /[\p{L}\d]/u.test(line)).slice(-45).join('\n').slice(-3500);
    return `## Terminal "${name}"${role ? ` (${role})` : ''}:\n${text || '(vazio ou fechado)'}`;
  }));
  return parts.join('\n\n') || '(não consegui ler os terminais)';
}

// No grupo só o que já entrou no main, sem nada de segurança. Os ecrãs dos terminais só vão na conversa privada com o dono.
export async function status(isPrivate: boolean): Promise<string> {
  const [log, terminals] = await Promise.all([commits(isPrivate), isPrivate ? screens() : '']);
  return redact([`Agora: ${new Date().toLocaleString('pt-PT')}`, lastProduction(), log, terminals && `# Ecrãs dos terminais neste momento\n${terminals}`].filter(Boolean).join('\n\n'));
}
