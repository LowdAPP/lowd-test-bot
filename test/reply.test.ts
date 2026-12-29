import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Inbox } from '../src/inbox.ts';
import { HELP, replyTo } from '../src/reply.ts';

const fresh = () => new Inbox(join(mkdtempSync(join(tmpdir(), 'bot-')), 'pedidos.json'));
const say = (inbox: Inbox, text: string, id = text) => replyTo({ id, text, author: 'Ana' }, inbox);

test('regista um bug por aprovar', () => {
  const inbox = fresh();
  assert.match(say(inbox, 'Bug Loja: botão pagar\nnão abre')!, /\*#1\* \(bug, loja\)/);
  const [item] = inbox.list();
  assert.equal(item!.text, 'botão pagar\nnão abre');
  assert.equal(item!.status, 'por aprovar');
});
test('a mesma mensagem não entra duas vezes', () => {
  const inbox = fresh();
  say(inbox, 'ideia crm: exportar', 'x'); say(inbox, 'ideia crm: exportar', 'x'); say(inbox, 'ideia crm: outra', 'y');
  assert.deepEqual(inbox.list().map(item => item.number), [1, 2]);
});
test('pede o que falta e não grava', () => {
  const inbox = fresh();
  assert.match(say(inbox, 'bug: não abre')!, /De que app/);
  assert.match(say(inbox, 'bug outra: x')!, /De que app/);
  assert.match(say(inbox, 'bug crm:')!, /Falta a descrição/);
  assert.equal(inbox.list().length, 0);
});
test('cala-se na conversa normal', () => {
  const inbox = fresh();
  for (const text of ['bom dia', 'encontrei um bug no crm', 'preciso de ajuda com isto', '📌 Registado como #1', HELP]) assert.equal(say(inbox, text), null);
});
test('ajuda e lista', () => {
  const inbox = fresh();
  assert.equal(say(inbox, 'Ajuda'), HELP);
  assert.match(say(inbox, 'lista')!, /Ainda não/);
  say(inbox, 'bug crm: falha');
  assert.match(say(inbox, 'lista')!, /\*#1\* crm: falha/);
});
