import assert from 'node:assert/strict';
import { parseCSV, toProducts, cartTotal, buildMessage, handLines, addLines } from './shop.js';

// parseCSV: aspas, vírgulas dentro de aspas, "" escapado, CRLF, linha final sem newline
const rows = parseCSV('a,b,c\r\n1,"x, y",3\r\n"he said ""hi""",,\r\n4,5,6');
assert.deepEqual(rows, [['a', 'b', 'c'], ['1', 'x, y', '3'], ['he said "hi"', '', ''], ['4', '5', '6']]);
assert.deepEqual(parseCSV('a,b\n\n1,2\n'), [['a', 'b'], ['1', '2']]);

// toProducts
const csv = 'id,nome,clube,categoria,preco,preco_personalizada,tamanhos,imagem,ativo\r\n' +
  'b1,"Benfica 24/25",Benfica,Camisolas,"16,50","20,00",S|M|L|XL,img/b1.png,sim\r\n' +
  'n1,NBA Lakers,Lakers,NBA,25,,M|L,img/n1.png,não\r\n';
const [p1, p2] = toProducts(parseCSV(csv));
assert.deepEqual(p1, { id: 'b1', nome: 'Benfica 24/25', clube: 'Benfica', categoria: 'Camisolas', preco: 16.5, preco_personalizada: 20, tamanhos: ['S', 'M', 'L', 'XL'], imagem: 'img/b1.png', ativo: true });
assert.equal(p2.preco, 25); assert.equal(p2.preco_personalizada, null); assert.equal(p2.ativo, false); assert.deepEqual(p2.tamanhos, ['M', 'L']);

// cartTotal
const cart = [
  { id: 'b1', nome: 'Benfica 24/25', tamanho: 'M', personalizacao: 'RAFA 10', preco: 20, qtd: 1 },
  { id: 'p1', nome: 'Porto 24/25', tamanho: 'L', personalizacao: null, preco: 16.5, qtd: 2 },
];
assert.equal(cartTotal(cart), 53);
assert.equal(cartTotal([]), 0);
assert.equal(cartTotal([{ preco: 0.1, qtd: 3 }]), 0.3);

// buildMessage
assert.equal(buildMessage(cart, 'Camarate'),
  'Olá Mr.Sports! Quero encomendar:\n' +
  '1x Benfica 24/25 — M — "RAFA 10" — 20,00€\n' +
  '2x Porto 24/25 — L — 33,00€\n' +
  'Total: 53,00€\n' +
  'Ponto de entrega: Camarate');
assert.ok(buildMessage(cart, '').endsWith('Ponto de entrega: ___'));

// handLines: tamanho obrigatório, personalização opcional (vazia conta como falta)
const ben = { id: 'b1', nome: 'Benfica 24/25', preco: 16.5, preco_personalizada: 20 };
const nba = { id: 'n1', nome: 'NBA Lakers', preco: 25, preco_personalizada: null };
let r = handLines([ben, nba], { b1: { size: 'M', pers: true, nome: 'rafa', num: '10' }, n1: {} });
assert.deepEqual(r.missing, [{ id: 'n1', nome: 'NBA Lakers', what: 'tamanho' }]);
assert.deepEqual(r.lines[0], { id: 'b1', nome: 'Benfica 24/25', tamanho: 'M', personalizacao: 'RAFA 10', preco: 20, qtd: 1 });
r = handLines([ben, nba], { b1: { size: 'L', pers: true, nome: ' ', num: '' }, n1: { size: 'XL', pers: true, nome: 'X' } });
assert.deepEqual(r.missing.map(m => m.what), ['nome']);
assert.equal(r.lines[1].personalizacao, null); assert.equal(r.lines[1].preco, 25); // NBA sem preço personalizado ignora pers

// addLines: adiciona várias de uma vez e junta iguais
const c2 = addLines([{ id: 'b1', nome: 'Benfica 24/25', tamanho: 'M', personalizacao: 'RAFA 10', preco: 20, qtd: 1 }], [
  { id: 'b1', nome: 'Benfica 24/25', tamanho: 'M', personalizacao: 'RAFA 10', preco: 20, qtd: 1 },
  { id: 'b1', nome: 'Benfica 24/25', tamanho: 'L', personalizacao: null, preco: 16.5, qtd: 1 },
  { id: 'n1', nome: 'NBA Lakers', tamanho: 'XL', personalizacao: null, preco: 25, qtd: 1 },
]);
assert.deepEqual(c2.map(i => [i.id, i.tamanho, i.qtd]), [['b1', 'M', 2], ['b1', 'L', 1], ['n1', 'XL', 1]]);
assert.equal(cartTotal(c2), 81.5);

console.log('shop.test.mjs: OK');
