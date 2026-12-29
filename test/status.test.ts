import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSecurity, redact } from '../src/status.ts';

test('esconde chaves, palavras-passe, emails e números', () => {
  const out = redact('ANTHROPIC_API_KEY=sk-ant-abc123def456ghi postgres://u:segredo@h/db a@b.pt +351 900 000 000');
  for (const leak of ['abc123', 'segredo@', 'a@b.pt', '900']) assert.ok(!out.includes(leak), out);
});
test('reconhece trabalho de segurança e deixa passar o resto', () => {
  assert.ok(isSecurity('Merge integration/main-sec-03: SEC-01'));
  assert.ok(isSecurity('fix: token exposto'));
  assert.ok(!isSecurity('Merge factory/111-menu-search'));
});
