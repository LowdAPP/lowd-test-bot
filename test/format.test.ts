import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { toImage, toWhatsApp, type Section } from '../src/format.ts';

const sections: Section[] = [
  { titulo: 'Loja', itens: [{ estado: 'espera', texto: 'Publicar em PRD' }, { estado: 'feito', texto: 'Pesquisa\nno menu' }] },
  { titulo: 'Como testar', itens: [{ estado: 'passo', texto: 'Abrir o menu' }, { estado: 'passo', texto: 'Pesquisar' }] },
  { titulo: 'Vazia', itens: [] }
];
test('listas por secção, ordenadas por estado', () => {
  assert.equal(toWhatsApp('Olá', sections), 'Olá\n\n*Loja*\n✅ Pesquisa no menu\n⏳ Publicar em PRD\n\n*Como testar*\n1. Abrir o menu\n2. Pesquisar');
  assert.equal(toWhatsApp('Só isto', []), 'Só isto');
});
test('desenha a imagem mesmo com caracteres especiais', async () => {
  const info = await sharp(await toImage([{ titulo: 'A & B <x>', itens: [{ estado: 'feito', texto: `"${'x'.repeat(200)}" & <b>` }] }])).metadata();
  assert.equal(info.format, 'png');
  assert.equal(info.width, 1080);
});
