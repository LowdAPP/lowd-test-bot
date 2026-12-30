import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Assistant, type Answer } from '../src/assistant.ts';
import { Inbox } from '../src/inbox.ts';

const fresh = () => new Inbox(join(mkdtempSync(join(tmpdir(), 'bot-')), 'pedidos.json'));
const message = (text: string, id = text) => ({ id, text, author: 'Rui', mentioned: true });
const plain = (resposta: string): Answer => ({ resposta, seccoes: [], imagem: false, pedido: null });

test('responde e regista o problema descrito à vontade', async () => {
  const inbox = fresh();
  const bot = new Assistant(inbox, async () => ({ resposta: 'Obrigado!', seccoes: [], imagem: false, pedido: { tipo: 'bug', app: 'loja', texto: 'pagar não abre' } }));
  assert.match((await bot.answer(message('@123 o pagar não abre no loja'))).text, /Obrigado![\s\S]*\*#1\* \(bug, loja\)/);
  assert.equal(inbox.list()[0]!.text, 'pagar não abre');
});
test('comando depois da marcação não gasta IA', async () => {
  const inbox = fresh();
  const bot = new Assistant(inbox, async () => { throw new Error('não devia'); });
  assert.match((await bot.answer(message('@123 bug crm: falha'))).text, /#1/);
  assert.match((await bot.answer(message('@123'))).text, /Diz!/);
});
test('responde mesmo quando a IA falha ou o limite acaba', async () => {
  const failing = new Assistant(fresh(), async () => { throw new Error('x'); });
  assert.match((await failing.answer(message('@1 olá'))).text, /não consegui/);
  const limited = new Assistant(fresh(), async () => plain('oi'), 1);
  assert.equal((await limited.answer(message('@1 olá'))).text, 'oi');
  assert.match((await limited.answer(message('@1 olá'))).text, /muitas mensagens/);
});
test('limite da IA: explica o que se passa e guarda a mensagem', async () => {
  const prompts: string[] = [];
  let down = true;
  const bot = new Assistant(fresh(), async prompt => { if (down) throw new Error('Claude falhou (código 1): usage limit reached'); prompts.push(prompt); return plain('ok'); });
  assert.match((await bot.answer(message('@1 a mesa não aparece'))).text, /limite de utilização/);
  down = false;
  await bot.answer(message('@1 olá'));
  assert.match(prompts[0]!, /a mesa não aparece/);
});
test('leva a conversa anterior para a resposta seguinte', async () => {
  const prompts: string[] = [];
  const bot = new Assistant(fresh(), async prompt => { prompts.push(prompt); return plain('De que app?'); });
  await Promise.all([bot.answer(message('@1 não abre')), bot.answer(message('@1 loja'))]);
  assert.match(prompts[1]!, /Rui: não abre\n\[.+\] Bot: De que app\?/);
});
