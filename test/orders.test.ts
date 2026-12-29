import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cleanTranscript } from '../src/audio.ts';
import { Assistant } from '../src/assistant.ts';
import { Inbox } from '../src/inbox.ts';
import { mustHavePin, Orders } from '../src/orders.ts';
import { Pin, weak } from '../src/pin.ts';
import { acceptsText, type Asked } from '../src/terminals.ts';

const PIN = '739104';
function setup(answer: Asked = { state: 'respondeu', text: 'tudo bem' }) {
  const file = join(mkdtempSync(join(tmpdir(), 'bot-')), 'pin.json');
  const clock = { now: 1_000_000 };
  const pin = new Pin(file, () => clock.now);
  const asked: string[] = [];
  const got: string[] = [];
  const orders = new Orders({ pin, now: () => clock.now, list: async () => [{ name: 'Orquestrador' }, { name: 'Shell' }, { name: 'Lupa', role: 'API Reviewer' }],
    ask: async (name, prompt) => { asked.push(`${name}|${prompt}`); return answer; }, summarize: async (_n, _q, text) => ({ text }) });
  const request = (mensagem: string, altera = false, nome = 'Orquestrador') => orders.request({ nome, mensagem, altera }, mensagem, async reply => { got.push(reply.text); });
  return { file, clock, pin, asked, got, orders, request };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

test('pergunta segue sem PIN, marcada como só leitura, e a resposta volta', async () => {
  const { request, asked, got } = setup();
  assert.match((await request('como está o job 123?')).text, /A enviar/);
  await settle();
  assert.match(asked[0]!, /^Orquestrador\|.*SÓ UMA PERGUNTA.*como está o job 123\?/);
  assert.match(got[0]!, /tudo bem/);
});
test('mudança só segue depois do PIN certo, e uma única vez', async () => {
  const { request, asked, orders, pin } = setup();
  assert.match((await request('trata do botão', true)).text, /ainda não há PIN/);
  pin.set(PIN);
  assert.match((await request('trata do botão', true)).text, /Preciso do PIN/);
  assert.match(orders.handle('111222')!.text, /errado/);
  await settle();
  assert.equal(asked.length, 0);
  assert.match(orders.handle(PIN)!.text, /A enviar/);
  assert.match(orders.handle(PIN)!.text, /Não há nenhum pedido/);
  await settle();
  assert.equal(asked.length, 1);
  assert.match(asked[0]!, /aprovou este pedido com o PIN/);
});
test('verbo de ação pede PIN mesmo que a IA diga que é pergunta', async () => {
  const { request, asked, pin } = setup();
  pin.set(PIN);
  assert.match((await request('corrige o botão pagar')).text, /Preciso do PIN/);
  await settle();
  assert.equal(asked.length, 0);
  for (const text of ['insere um cliente', 'podes criar a unidade', 'avança com a opção a', 'diz-lhe para atualizar']) assert.ok(mustHavePin(text), text);
  for (const text of ['o que mudou hoje?', 'como está o job 123?', 'quais são as credenciais da demo?', 'o que falta?']) assert.ok(!mustHavePin(text), text);
});
test('três PIN errados bloqueiam, também depois de reiniciar; passa ao fim de uma hora', async () => {
  const { request, orders, pin, clock, file, asked } = setup();
  pin.set(PIN);
  await request('x', true);
  orders.handle('000001'); orders.handle('000002');
  assert.match(orders.handle('000003')!.text, /bloqueado/);
  assert.equal(new Pin(file, () => clock.now).check(PIN), false);
  assert.match((await request('x', true)).text, /bloqueado/);
  clock.now += 3_600_001;
  assert.equal(pin.check(PIN), true);
  assert.equal(asked.length, 0);
});
test('pedido expira em 5 minutos e pode ser cancelado', async () => {
  const { request, orders, pin, clock, asked } = setup();
  pin.set(PIN);
  await request('x', true);
  clock.now += 300_001;
  assert.match(orders.handle(PIN)!.text, /Não há nenhum pedido/);
  await request('x', true);
  assert.match(orders.handle('cancelar')!.text, /Cancelado/);
  assert.match(orders.handle(PIN)!.text, /Não há nenhum pedido/);
  await settle();
  assert.equal(asked.length, 0);
});
test('recusa o Shell, terminais desconhecidos e publicar em PRD', async () => {
  const { request, asked, pin } = setup();
  pin.set(PIN);
  assert.match((await request('ls', false, 'Shell')).text, /Não posso/);
  assert.match((await request('olá', false, 'Outro')).text, /Não posso/);
  assert.match((await request('publica em PRD', true)).text, /só contigo/);
  await settle();
  assert.equal(asked.length, 0);
});
test('encontra o terminal mesmo com a função atrás do nome', async () => {
  const { request, asked } = setup();
  assert.match((await request('que falta?', false, 'Lupa (API Reviewer)')).text, /A enviar/);
  await settle();
  assert.match(asked[0]!, /^Lupa\|/);
});
test('chaves nunca saem do Mac; credenciais da demo chegam ao dono', async () => {
  const { request, got } = setup({ state: 'respondeu', text: 'demo@example.com / Demo-1234, chave sk-ant-abc123def456ghi' });
  await request('credenciais da demo?');
  await settle();
  assert.match(got[0]!, /demo@example\.com \/ Demo-1234/);
  assert.ok(!got[0]!.includes('abc123'));
});
test('PIN guardado só como hash; PIN fáceis recusados', () => {
  const { pin, file } = setup();
  pin.set(PIN);
  assert.ok(!readFileSync(file, 'utf8').includes(PIN));
  for (const easy of ['123456', '000000', '987654', '1234', 'abcdef']) assert.ok(weak(easy), easy);
  assert.equal(weak(PIN), null);
});
test('o PIN não chega à IA nem à memória da conversa', async () => {
  const { orders } = setup();
  const prompts: string[] = [];
  const bot = new Assistant(new Inbox(join(mkdtempSync(join(tmpdir(), 'bot-')), 'p.json')), async prompt => { prompts.push(prompt); return { resposta: 'ok', seccoes: [], imagem: false, pedido: null }; }, 30, async () => null, { orders, names: async () => '- Orquestrador', deliver: () => async () => {} });
  const message = (text: string) => ({ id: text, text, author: 'Ana', isPrivate: true, owner: true });
  await bot.answer(message(PIN));
  await bot.answer(message('olá'));
  assert.equal(prompts.length, 1);
  assert.ok(!prompts[0]!.includes(PIN));
});
test('voz mostra o que foi ouvido e não serve para o PIN', async () => {
  const { orders, request, pin, asked } = setup();
  pin.set(PIN);
  await request('x', true);
  const bot = new Assistant(new Inbox(join(mkdtempSync(join(tmpdir(), 'bot-')), 'p.json')), async () => ({ resposta: 'ok', seccoes: [], imagem: false, pedido: null }), 30, async () => null, { orders, names: async () => '', deliver: () => async () => {} });
  const say = (text: string) => bot.answer({ id: text, text, author: 'Ana', isPrivate: true, owner: true, voice: true });
  assert.match((await say('como está?')).text, /🎙️ _como está\?_\n\nok/);
  assert.match((await say('739 104.')).text, /só se aceita escrito/);
  assert.match((await say(PIN)).text, /só se aceita escrito/);
  await settle();
  assert.equal(asked.length, 0);
});
test('silêncio não vira pedido', () => {
  for (const noise of ['[Música]', ' ... ', 'Legendas por alguém', '(silêncio)']) assert.equal(cleanTranscript(noise), '');
  assert.equal(cleanTranscript('\n Como está o job?\n'), 'Como está o job?');
});
test('no grupo a IA não consegue mandar nada a um terminal', async () => {
  const bot = new Assistant(new Inbox(join(mkdtempSync(join(tmpdir(), 'bot-')), 'p.json')), async () => ({ resposta: 'só em privado', seccoes: [], imagem: false, pedido: null, terminal: { nome: 'Orquestrador', mensagem: 'x', altera: false } }));
  assert.equal((await bot.answer({ id: '1', text: '@1 pergunta ao orquestrador', author: 'Rui', mentioned: true })).text, 'só em privado');
});
test('só escreve com a caixa do Claude aberta', () => {
  const line = '─'.repeat(40);
  const footer = '  ⏵⏵ auto mode on (shift+tab to cycle) · ← 7 agents';
  assert.ok(acceptsText(['texto', line, '❯ ', line, footer].join('\n')));
  assert.ok(!acceptsText('ana@Mac loja %'));
  assert.ok(!acceptsText(['Hooks need review', '› 1. Review hooks', '  2. Trust all', '  enter confirm · esc skip'].join('\n')));
  assert.ok(!acceptsText([line, 'Do you want to proceed?', '❯ 1. Yes', '  2. No', footer].join('\n')));
  assert.ok(!acceptsText([line, '❯ ', line, footer, 'ana@Mac api %'].join('\n')));
  assert.ok(!acceptsText(['Escolhe uma opção', line, 'Sim', line, footer].join('\n')));
  assert.ok(!acceptsText(''));
});
