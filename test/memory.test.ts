import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Assistant } from '../src/assistant.ts';
import { Inbox } from '../src/inbox.ts';
import { Memory } from '../src/memory.ts';
import { Orders } from '../src/orders.ts';
import { Pin } from '../src/pin.ts';

const dir = () => mkdtempSync(join(tmpdir(), 'bot-'));
const DAY = 86_400_000;

test('a conversa e os factos sobrevivem a reiniciar', () => {
  const file = join(dir(), 'm.db');
  const before = new Memory(file);
  before.exchange('grupo', 'Rui', 'não abre', 'De que app?');
  before.command('grupo', 'Lembra-te que o Rui testa em iPhone', true);
  const context = new Memory(file).context('grupo', 'olá');
  assert.match(context, /- o Rui testa em iPhone/);
  assert.match(context, /Rui: não abre\n\[.+\] Bot: De que app\?/);
});
test('o privado nunca aparece no grupo; factos e avisos do grupo aparecem no privado', () => {
  const memory = new Memory(':memory:');
  memory.exchange('privado', 'Ana', 'segredo-conversa', 'ok');
  memory.terminal('privado', 'como está', 'segredo-terminal');
  memory.command('privado', 'lembra-te que segredo-facto', true);
  memory.command('grupo', 'lembra-te que facto-publico', true);
  memory.announced('Loja, publicado: pesquisa');
  const group = memory.context('grupo', 'segredo conversa terminal facto');
  assert.ok(!group.includes('segredo-'), group);
  assert.ok(!memory.command('grupo', 'o que sabes?', true)!.includes('segredo-'));
  assert.match(memory.command('grupo', 'esquece o 1', true)!, /Não tenho/);
  for (const text of ['segredo-conversa', 'segredo-terminal', 'segredo-facto', 'facto-publico', 'pesquisa']) assert.ok(memory.context('privado', 'x').includes(text), text);
});
test('só o dono manda lembrar, ver e esquecer', () => {
  const memory = new Memory(':memory:');
  for (const text of ['lembra-te que x', 'o que sabes?', 'esquece o 1']) assert.match(memory.command('grupo', text, false)!, /Só o dono/);
  assert.equal(memory.facts('grupo').length, 0);
  assert.match(memory.command('privado', 'Lembre que gosta de listas', true)!, /\*1\*/);
  assert.match(memory.command('privado', 'O que sabes?', true)!, /\*1\.\* gosta de listas/);
  assert.match(memory.command('privado', 'esquece o 1.', true)!, /Esqueci/);
  assert.equal(memory.facts('privado').length, 0);
  for (const text of ['lembras-te do que disse o Rui?', 'o que sabes sobre o job 12?', 'bom dia']) assert.equal(memory.command('privado', text, true), null, text);
});
test('credenciais não chegam ao disco', () => {
  const file = join(dir(), 'm.db');
  const memory = new Memory(file);
  memory.exchange('privado', 'Ana', 'credenciais da demo?', 'Abacaxi-1');
  memory.terminal('privado', 'acesso à demo?', 'demo@example.com / Abacaxi-2');
  memory.terminal('privado', 'chave?', 'sk-ant-abacaxi123456789');
  assert.match(memory.command('privado', 'lembra-te que a senha é Abacaxi-3', true)!, /Não guardo/);
  assert.match(memory.command('privado', 'lembra-te que 739104', true)!, /Não guardo/);
  assert.ok(!/abacaxi|739104/i.test(readFileSync(file, 'latin1')));
});
test('conversas acabam aos 30 dias, também no ficheiro; factos ficam', () => {
  const file = join(dir(), 'm.db');
  let now = 100 * DAY;
  const memory = new Memory(file, () => now);
  memory.exchange('grupo', 'Rui', 'palavra-antiga', 'ok');
  memory.command('grupo', 'lembra-te que facto-duradouro', true);
  now += 29 * DAY;
  assert.match(memory.context('grupo', 'x'), /palavra-antiga/);
  now += 2 * DAY;
  assert.ok(!memory.context('grupo', 'x').includes('palavra-antiga'));
  assert.match(memory.context('grupo', 'x'), /facto-duradouro/);
  assert.ok(!readFileSync(file, 'latin1').includes('palavra-antiga'));
});
test('encontra uma troca antiga pelas palavras da pergunta', () => {
  const memory = new Memory(':memory:');
  memory.terminal('privado', 'x', '*Provador*: a jornada 1 passou');
  for (let index = 0; index < 30; index++) memory.exchange('privado', 'Ana', `mensagem ${index}`, 'certo');
  assert.ok(!memory.context('privado', 'bom dia').includes('jornada 1'));
  assert.match(memory.context('privado', 'o que disse o provador?'), /jornada 1 passou/);
});
test('a resposta do terminal entra na memória; o PIN não', async () => {
  const file = join(dir(), 'm.db');
  const memory = new Memory(file);
  const pin = new Pin(join(dir(), 'pin.json'));
  pin.set('739104');
  const orders = new Orders({ pin, list: async () => [{ name: 'Lupa' }], ask: async () => ({ state: 'respondeu', text: 'botao-tratado' }), summarize: async (_n, _q, text) => ({ text }) });
  const got: string[] = [];
  const bot = new Assistant(new Inbox(join(dir(), 'p.json')), async () => ({ resposta: 'ok', seccoes: [], imagem: false, pedido: null, terminal: { nome: 'Lupa', mensagem: 'trata do botão', altera: true } }), 30, async () => null,
    { orders, names: async () => '- Lupa', deliver: () => async reply => { got.push(reply.text); } }, memory, 'privado');
  const say = (text: string) => bot.answer({ id: text, text, author: 'Ana', isPrivate: true, owner: true });
  await say('trata do botão');
  await say('739104');
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.match(got[0]!, /botao-tratado/);
  assert.match(memory.context('privado', 'x'), /botao-tratado/);
  assert.ok(!readFileSync(file, 'latin1').includes('739104'));
});
