// node --test   (testes das funções puras usadas por corrigir.mjs e avaliar.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerEntrega, manterOutrasEquipes } from './avaliacao-comum.mjs';

test('lerEntrega usa a linha do equipes.csv impressa pela bancada', () => {
  const e = lerEntrega('Grupo 3;https://github.com/ana/servicehub.git;etapa-final\nGerado em 08/12/2026\n15 de 15 aprovados');
  assert.equal(e.equipe, 'Grupo 3');
  assert.equal(e.repositorio, 'https://github.com/ana/servicehub');
  assert.equal(e.ref, 'etapa-final');
  assert.equal(e.declarado, '15/15');
});

test('lerEntrega sem a linha do csv usa o campo Repositório e o nome do aluno', () => {
  const e = lerEntrega('Aluno / equipe Carla Dias\nRepositório https://github.com/carladias/servicehub\nURL da API http://localhost:8090\n15 de 15 aprovados');
  assert.equal(e.equipe, 'Carla Dias');
  assert.equal(e.repositorio, 'https://github.com/carladias/servicehub');
  assert.equal(e.ref, 'etapa-final');
});

test('lerEntrega aceita o rótulo colado no link e tira só o .git do fim', () => {
  assert.equal(lerEntrega('Repositóriohttps://github.com/a/b.git').repositorio, 'https://github.com/a/b');
  // nome de repositório que termina em ponto é válido no GitHub
  assert.equal(lerEntrega('Repositório https://github.com/d/ServiceHub-API..git').repositorio, 'https://github.com/d/ServiceHub-API.');
});

test('lerEntrega sem rótulo usa o primeiro link de repositório do texto, ignorando o exemplo da tela', () => {
  const e = lerEntrega('ver https://github.com/usuario/repo e entregue https://github.com/bia/api-final');
  assert.equal(e.repositorio, 'https://github.com/bia/api-final');
});

test('lerEntrega aceita link escrito sem https:// e devolve o endereço completo', () => {
  const e = lerEntrega('Repositório GitHub\ngithub.com/gabi/Checkpoint-API\nVersão 1.0.0');
  assert.equal(e.repositorio, 'https://github.com/gabi/Checkpoint-API');
});

test('lerEntrega marca PDF sem texto (só imagem) para leitura manual', () => {
  const e = lerEntrega('  \n ');
  assert.equal(e.repositorio, '');
  assert.match(e.erro, /só imagem/);
});

const CSV = '﻿"equipe";"repositorio"\n"Ana";"https://github.com/ana/x"\n"Bia";"https://github.com/bia/y"\n';

test('manterOutrasEquipes tira só as equipes que serão avaliadas de novo', () => {
  assert.equal(manterOutrasEquipes(CSV, ['Bia']), '﻿"equipe";"repositorio"\n"Ana";"https://github.com/ana/x"\n');
});

test('manterOutrasEquipes devolve vazio quando não há planilha ou só sobra o cabeçalho', () => {
  assert.equal(manterOutrasEquipes(null, ['Ana']), '');
  assert.equal(manterOutrasEquipes(CSV, ['Ana', 'Bia']), '');
});
