import { mkdirSync } from 'node:fs';
import { Pin, weak } from './pin.ts';

if (!process.stdin.isTTY) throw new Error('Corre isto diretamente num terminal, para o PIN não ficar registado em lado nenhum.');
process.umask(0o077);

const hidden = (question: string) => new Promise<string>(resolve => {
  process.stdout.write(question);
  process.stdin.setRawMode(true).setEncoding('utf8').resume();
  let value = '';
  const read = (data: string) => {
    for (const key of data) {
      if (key === '\u0003') { process.stdin.setRawMode(false); process.stdout.write('\n'); process.exit(1); }
      if (key === '\r' || key === '\n') {
        process.stdin.off('data', read).setRawMode(false).pause();
        process.stdout.write('\n');
        return resolve(value);
      }
      value = key === '\u007f' ? value.slice(0, -1) : value + key;
    }
  };
  process.stdin.on('data', read);
});

const pin = await hidden('PIN novo (6 a 12 algarismos, não aparece no ecrã): ');
const problem = weak(pin) ?? (await hidden('Repete o PIN: ') === pin ? null : 'Os dois não são iguais.');
if (problem) { console.error(`${problem} Nada foi guardado.`); process.exit(1); }
mkdirSync('data', { recursive: true });
new Pin('data/pin.json').set(pin);
console.log('PIN guardado. Não é preciso reiniciar o bot.');
