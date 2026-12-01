// Correção a partir dos PDFs entregues pelos alunos.
//
//   node corrigir.mjs <pasta-com-os-pdfs> [--nota-max 25] [--limite 0.9] [--min-arquivos 3]
//                     [--referencia-src ../src] [--saida avaliacao] [--porta 18090] [--copiar-env]
//
// 1. Lê cada PDF gerado pela bancada: aluno, repositório e o resultado que o aluno declarou.
// 2. Roda avaliar.mjs uma vez por repositório (vários alunos da mesma equipe = uma execução).
// 3. Compara os .java linha a linha com a referência e entre as equipes.
// 4. Grava <saida>/correcao.csv: uma linha por PDF, com a nota sugerida e o que revisar.
// A nota é proporcional aos passos aprovados na execução do professor, não no PDF do aluno.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { arquivosParecidos, lerCsv, linhasJava, slug } from './avaliacao-comum.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const COM_VALOR = ['--nota-max', '--limite', '--min-arquivos', '--referencia-src', '--saida', '--porta'];
const pasta = args.find((a, i) => !a.startsWith('--') && !COM_VALOR.includes(args[i - 1]));
if (!pasta || !existsSync(pasta)) {
  console.error('Uso: node corrigir.mjs <pasta-com-os-pdfs> [--nota-max 25] [--limite 0.9] [--min-arquivos 3] [--saida avaliacao]');
  process.exit(1);
}
const notaMax = Number(opt('--nota-max', 25));
const limite = Number(opt('--limite', 0.9));
const minArquivos = Number(opt('--min-arquivos', 3));
const refSrc = resolve(opt('--referencia-src', join(here, '..', 'src')));
const saida = resolve(opt('--saida', join(here, 'avaliacao')));

// ---------- 1. leitura dos PDFs ----------
async function textoDoPdf(arquivo) {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(arquivo)), useSystemFonts: true, disableFontFace: true }).promise;
  let texto = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const conteudo = await (await doc.getPage(i)).getTextContent();
    // texto em fonte monoespaçada chega em pedaços ("G", "rupo", " "): junta sem espaço extra
    texto += conteudo.items.map((it) => it.str + (it.hasEOL ? '\n' : '')).join('');
  }
  return texto;
}

function lerEntrega(texto) {
  // a linha do equipes.csv que a bancada imprime no fim do PDF: equipe;https://github.com/u/r.git;etapa-final
  const linha = texto.match(/([^\n;]+);(https:\/\/(?:www\.)?github\.com\/[\w.-]+\/[\w.-]+);([\w./-]+?)(?=Gerado|\s|$)/);
  const placar = texto.match(/(\d+) de (\d+) aprovados/);
  return {
    equipe: linha ? linha[1].trim() : '',
    repositorio: linha ? linha[2].replace(/\.git$/, '') : '',
    ref: linha ? linha[3] : 'etapa-final',
    declarado: placar ? `${placar[1]}/${placar[2]}` : '',
    executadoEm: (texto.match(/Executado em\s*([\d/]+,\s*[\d:]+)/) || [])[1] || '',
  };
}

const pdfs = readdirSync(pasta).filter((f) => f.toLowerCase().endsWith('.pdf')).sort();
if (!pdfs.length) {
  console.error(`Nenhum PDF em ${pasta}.`);
  process.exit(1);
}
const entregas = [];
for (const arquivo of pdfs) {
  try {
    entregas.push({ arquivo, ...lerEntrega(await textoDoPdf(join(pasta, arquivo))) });
  } catch (err) {
    entregas.push({ arquivo, equipe: '', repositorio: '', erro: `PDF ilegível (${err.message})` });
  }
}

// um repositório = uma execução, mesmo que vários alunos da equipe tenham enviado PDF
const porRepo = new Map();
for (const e of entregas.filter((x) => x.repositorio)) {
  const chave = e.repositorio.toLowerCase();
  if (!porRepo.has(chave)) {
    let nome = (e.equipe || basename(e.arquivo, '.pdf')).replace(/[;,]/g, ' ').trim();
    while ([...porRepo.values()].some((r) => slug(r.nome) === slug(nome))) nome += ' 2';
    porRepo.set(chave, { nome, repositorio: e.repositorio, ref: e.ref });
  }
  e.chave = chave;
}
console.log(`${pdfs.length} PDF(s), ${porRepo.size} repositório(s) distinto(s).`);

// ---------- 2. execução da bancada contra cada repositório ----------
mkdirSync(saida, { recursive: true });
if (porRepo.size) {
  const lista = join(saida, 'equipes-da-correcao.csv');
  writeFileSync(lista, `equipe;repositorio;ref\n${[...porRepo.values()].map((r) => `${r.nome};${r.repositorio}.git;${r.ref}`).join('\n')}\n`);
  const repasse = ['--saida', saida];
  if (opt('--porta')) repasse.push('--porta', opt('--porta'));
  if (args.includes('--copiar-env')) repasse.push('--copiar-env');
  spawnSync(process.execPath, [join(here, 'avaliar.mjs'), lista, ...repasse], { stdio: 'inherit' });
}
const avaliacoes = existsSync(join(saida, 'resultados.csv')) ? lerCsv(join(saida, 'resultados.csv')) : [];
const avaliacaoDe = (nome) => avaliacoes.find((a) => a.equipe === nome);

// ---------- 3. plágio: linha a linha, contra a referência e entre equipes ----------
console.log('\nComparando o código linha a linha…');
const referencia = linhasJava(refSrc);
const equipes = [...porRepo.values()].map((r) => ({ ...r, linhas: linhasJava(join(saida, slug(r.nome), 'repo')) }));
for (const eq of equipes) {
  eq.daReferencia = referencia.size ? arquivosParecidos(eq.linhas, referencia, limite) : [];
  eq.copiadosDaRef = new Set(eq.daReferencia.map((x) => x.a));
  eq.deOutras = [];
}
for (let i = 0; i < equipes.length; i++) {
  for (let j = i + 1; j < equipes.length; j++) {
    const [a, b] = [equipes[i], equipes[j]];
    // arquivo que já veio da referência não conta duas vezes
    const pares = arquivosParecidos(a.linhas, b.linhas, limite).filter((p) => !a.copiadosDaRef.has(p.a) && !b.copiadosDaRef.has(p.b));
    if (pares.length) {
      a.deOutras.push({ com: b.nome, pares });
      b.deOutras.push({ com: a.nome, pares: pares.map((p) => ({ a: p.b, b: p.a, pct: p.pct })) });
    }
  }
}
const pct = (x) => `${Math.round(x * 100)}%`;
for (const eq of equipes) {
  const dir = join(saida, slug(eq.nome), 'resultado');
  mkdirSync(dir, { recursive: true });
  const blocos = [
    `Arquivos com ${pct(limite)} ou mais de linhas iguais (mínimo de ${minArquivos} arquivos para sinalizar)`,
    '', `Referência (${eq.daReferencia.length}):`, ...eq.daReferencia.map((x) => `  ${x.a}  ~  ${x.b}  (${pct(x.pct)})`),
    ...eq.deOutras.flatMap((o) => ['', `${o.com} (${o.pares.length}):`, ...o.pares.map((x) => `  ${x.a}  ~  ${x.b}  (${pct(x.pct)})`)]),
  ];
  writeFileSync(join(dir, 'plagio.txt'), `${blocos.join('\n')}\n`);
}

// ---------- 4. nota sugerida e planilha ----------
const cols = ['arquivo_pdf', 'equipe', 'repositorio', 'commit', 'executado_pelo_aluno_em', 'declarado_no_pdf', 'execucao_professor',
  'nota_sugerida', 'revisar', 'copia_da_referencia', 'copia_entre_equipes', 'resultado', 'observacoes'];
const linhas = entregas.map((e) => {
  const eq = equipes.find((x) => porRepo.get(e.chave) && x.nome === porRepo.get(e.chave).nome);
  const av = eq ? avaliacaoDe(eq.nome) : null;
  const revisar = [];
  let nota = '';
  if (!e.repositorio) revisar.push(e.erro || 'PDF sem link do repositório (não gerado pela bancada atual?)');
  else if (!av || /^NÃO AVALIADA/.test(av.resultado)) revisar.push('repositório não avaliado (veja os logs)');
  else {
    const [ok, total] = av.aprovados.split('/').map(Number);
    nota = ((notaMax * ok) / total).toFixed(1).replace('.', ',');
    if (e.declarado && e.declarado !== av.aprovados) revisar.push(`divergência: PDF ${e.declarado}, execução ${av.aprovados}`);
  }
  if (eq && eq.daReferencia.length >= minArquivos) revisar.push(`cópia da referência (${eq.daReferencia.length} arquivos)`);
  const suspeitas = eq ? eq.deOutras.filter((o) => o.pares.length >= minArquivos) : [];
  if (suspeitas.length) revisar.push(`código igual ao de ${suspeitas.map((o) => o.com).join(', ')}`);
  return {
    arquivo_pdf: e.arquivo, equipe: e.equipe, repositorio: e.repositorio, commit: av ? av.commit : '',
    executado_pelo_aluno_em: e.executadoEm || '', declarado_no_pdf: e.declarado || '', execucao_professor: av ? av.aprovados : '',
    nota_sugerida: nota, revisar: revisar.join(' · '),
    copia_da_referencia: eq ? eq.daReferencia.length : '',
    copia_entre_equipes: eq ? eq.deOutras.map((o) => `${o.com}: ${o.pares.length}`).join(' · ') : '',
    resultado: av ? av.resultado : '', observacoes: av ? av.observacoes : '',
  };
});
const csv = join(saida, 'correcao.csv');
writeFileSync(csv, `﻿${cols.join(';')}\n${linhas.map((l) => cols.map((c) => `"${String(l[c] ?? '').replace(/"/g, '""')}"`).join(';')).join('\n')}\n`);

console.log(`\nNota máxima ${notaMax}. ${linhas.filter((l) => l.revisar).length} de ${linhas.length} entrega(s) para revisar.`);
for (const l of linhas) console.log(`  ${l.arquivo_pdf}: ${l.nota_sugerida || '—'}${l.revisar ? `  [REVISAR: ${l.revisar}]` : ''}`);
console.log(`\nPlanilha: ${csv}`);
