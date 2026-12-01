// Funções compartilhadas por avaliar.mjs e corrigir.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

/** Nome de pasta seguro a partir do nome da equipe. */
export function slug(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'equipe';
}

// ---------- impressão digital: arquivos .java idênticos ----------
// Mensagens de erro não servem (o Mapa e as apostilas mostram as mesmas); conteúdo de código serve.
// Normaliza para resistir a troca de pacote, imports, comentários e formatação; ignora arquivos pequenos.
const MIN_TAMANHO = 400;

function normalizarJava(texto) {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/^\s*(package|import)\s.*$/gm, '')
    .replace(/\s+/g, '');
}

/** [{ arquivo, hash }] de cada .java (normalizado) sob raiz. */
export function hashesJava(raiz) {
  const lista = [];
  const visitar = (dir) => {
    for (const nome of readdirSync(dir, { withFileTypes: true })) {
      if (nome.name.startsWith('.') || ['target', 'node_modules', 'build'].includes(nome.name)) continue;
      const p = join(dir, nome.name);
      if (nome.isDirectory()) visitar(p);
      else if (nome.name.endsWith('.java')) {
        const n = normalizarJava(readFileSync(p, 'utf8'));
        if (n.length >= MIN_TAMANHO) lista.push({ arquivo: relative(raiz, p), hash: createHash('sha256').update(n).digest('hex') });
      }
    }
  };
  if (existsSync(raiz)) visitar(raiz);
  return lista;
}

// ---------- comparação linha a linha ----------
// Pega também a cópia levemente alterada (uma variável renomeada, um método a mais).
// Linhas curtas ("}", "@Override", "return x;") aparecem em qualquer projeto e ficam de fora.
const MIN_LINHA = 12;
const MIN_LINHAS_ARQUIVO = 15;

/** Map caminho → { nome, linhas[] } de cada .java com linhas significativas suficientes. */
export function linhasJava(raiz) {
  const mapa = new Map();
  const visitar = (dir) => {
    for (const nome of readdirSync(dir, { withFileTypes: true })) {
      if (nome.name.startsWith('.') || ['target', 'node_modules', 'build'].includes(nome.name)) continue;
      const p = join(dir, nome.name);
      if (nome.isDirectory()) visitar(p);
      else if (nome.name.endsWith('.java')) {
        const linhas = readFileSync(p, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .split(/\r?\n/)
          .map((l) => l.replace(/\/\/.*$/, '').replace(/\s+/g, ' ').trim())
          .filter((l) => l.length >= MIN_LINHA && !/^(package|import)\s/.test(l));
        if (linhas.length >= MIN_LINHAS_ARQUIVO) mapa.set(relative(raiz, p), { nome: nome.name, linhas });
      }
    }
  };
  if (existsSync(raiz)) visitar(raiz);
  return mapa;
}

/** Fração das linhas do arquivo menor que aparecem no outro (contando repetições). */
export function similaridade(a, b) {
  const [menor, maior] = a.length <= b.length ? [a, b] : [b, a];
  const estoque = new Map();
  for (const l of maior) estoque.set(l, (estoque.get(l) || 0) + 1);
  let iguais = 0;
  for (const l of menor) {
    const n = estoque.get(l);
    if (n) { iguais += 1; estoque.set(l, n - 1); }
  }
  return iguais / menor.length;
}

/** Pares de arquivos de mesmo nome com similaridade >= limite: [{ a, b, pct }]. */
export function arquivosParecidos(mapaA, mapaB, limite = 0.9) {
  const porNome = new Map();
  for (const [caminho, f] of mapaB) porNome.set(f.nome, [...(porNome.get(f.nome) || []), [caminho, f]]);
  const achados = [];
  for (const [caminhoA, fa] of mapaA) {
    for (const [caminhoB, fb] of porNome.get(fa.nome) || []) {
      const pct = similaridade(fa.linhas, fb.linhas);
      if (pct >= limite) achados.push({ a: caminhoA, b: caminhoB, pct });
    }
  }
  return achados;
}

/** Lê a lista de hashes da referência (formato de avaliar.mjs --gerar-referencia): Map hash → arquivo. */
export function lerReferencia(arquivo) {
  if (!arquivo || !existsSync(arquivo)) return new Map();
  return new Map(readFileSync(arquivo, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, 64), l.slice(65)]));
}

/** CSV separado por ; com campos entre aspas (o que avaliar.mjs grava). */
export function lerCsv(arquivo) {
  const linhas = readFileSync(arquivo, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const campos = (l) => [...l.matchAll(/"((?:[^"]|"")*)"|([^;]+)|(?<=;|^)(?=;|$)/g)].map((m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"'));
  const [cab, ...resto] = linhas.map(campos);
  return resto.map((v) => Object.fromEntries(cab.map((c, i) => [c, v[i] ?? ''])));
}
