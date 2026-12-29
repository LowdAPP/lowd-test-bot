import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { People } from '../src/people.ts';

const fresh = () => new People(join(mkdtempSync(join(tmpdir(), 'bot-')), 'pessoas.json'));

test('encontra pelo primeiro nome, sem o número do aparelho', () => {
  const people = fresh();
  assert.equal(people.find('Rui'), null);
  people.learn('123:7@lid', 'Ruí Silva');
  people.learn('456@lid', 'Ruivo');
  assert.equal(people.find('rui'), '123@lid');
});
test('com dois nomes iguais não marca ninguém', () => {
  const people = fresh();
  people.learn('1@lid', 'Rui A'); people.learn('2@lid', 'Rui B');
  assert.equal(people.find('Rui'), null);
});
