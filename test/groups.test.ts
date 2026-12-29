import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Groups } from '../src/groups.ts';

test('encontra o grupo sem ligar a maiúsculas e espaços', () => {
  const groups = new Groups('Grupo Testes');
  groups.merge([{ id: 'a', subject: 'Família' }]);
  assert.equal(groups.id, null);
  groups.merge([{ id: 'b', subject: ' grupo  TESTES ' }]);
  assert.equal(groups.id, 'b');
});
test('segue mudanças de nome e ignora mudanças parciais', () => {
  const groups = new Groups('Grupo Testes');
  groups.merge([{ id: 'a', subject: 'Outro' }]);
  groups.merge([{ id: 'a', subject: 'Grupo Testes' }]);
  groups.merge([{ id: 'a' }]);
  assert.equal(groups.id, 'a');
});
test('com dois grupos iguais não escolhe nenhum', () => {
  const groups = new Groups('Grupo Testes');
  groups.merge([{ id: 'a', subject: 'Grupo Testes' }, { id: 'b', subject: 'Grupo Testes' }]);
  assert.equal(groups.id, null);
});
