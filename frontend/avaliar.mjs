// Avaliação em lote: roda a bancada contra o código do GitHub de cada equipe, não contra a máquina do aluno.
//
//   node avaliar.mjs equipes.csv [--saida avaliacao] [--porta 18090] [--copiar-env] [--referencia arquivo.txt]
//   node avaliar.mjs --gerar-referencia ../src      (uma vez, no projeto de referência: grava os hashes)
//
// equipes.csv (separador ; ou ,):   equipe;repositorio;ref        (ref opcional, padrão etapa-final)
// Para cada equipe: clona na ref, sobe o compose dela com portas e nomes trocados (nada colide com
// outros containers da máquina), espera /api/v1/info, roda o Playwright, guarda PDF, JSON e logs e
// derruba tudo. Ao final de cada equipe, atualiza <saida>/resultados.csv.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync, appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const csvPath = args.find((a, i) => !a.startsWith('--') && !['--saida', '--porta', '--referencia', '--gerar-referencia'].includes(args[i - 1]));
const saida = resolve(opt('--saida', join(here, 'avaliacao')));
const porta = Number(opt('--porta', 18090));
const copiarEnv = args.includes('--copiar-env');
const refPadrao = resolve(here, '..', 'docs', 'ensino', 'gabaritos', 'impressao-digital-referencia.txt');

// ---------- impressão digital: arquivos .java idênticos aos da referência ----------
// Mensagens de erro não servem (o Mapa e as apostilas mostram as mesmas); conteúdo de código serve.
// Normaliza para resistir a troca de pacote, imports, comentários e formatação.
const MIN_TAMANHO = 400;
function normalizarJava(texto) {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/^\s*(package|import)\s.*$/gm, '')
    .replace(/\s+/g, '');
}
function hashesJava(raiz) {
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

if (args.includes('--gerar-referencia')) {
  const src = resolve(opt('--gerar-referencia', join(here, '..', 'src')));
  const destino = resolve(opt('--referencia', refPadrao));
  const lista = hashesJava(src);
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, `# hashes dos .java da referência (normalizados); gerado por avaliar.mjs --gerar-referencia\n${lista.map((x) => `${x.hash} ${x.arquivo}`).join('\n')}\n`);
  console.log(`${lista.length} arquivos em ${destino}`);
  process.exit(0);
}

if (!csvPath) {
  console.error('Uso: node avaliar.mjs equipes.csv [--saida avaliacao] [--porta 18090] [--copiar-env] [--referencia arquivo.txt]');
  process.exit(1);
}
const refArquivo = opt('--referencia', existsSync(refPadrao) ? refPadrao : null);
const referencia = new Map(refArquivo
  ? readFileSync(refArquivo, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, 64), l.slice(65)])
  : []);

const MAPA_PORTA_API = 8090;
const TEMPO_BUILD_MS = 20 * 60_000;
const TEMPO_INFO_MS = 4 * 60_000;
const playwright = join(here, 'node_modules', '.bin', process.platform === 'win32' ? 'playwright.cmd' : 'playwright');

function run(cmd, cmdArgs, { cwd, env, timeout = 120_000, input } = {}) {
  const r = spawnSync(cmd, cmdArgs, {
    cwd, env: { ...process.env, ...env }, timeout, input, encoding: 'utf8',
    shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
  });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`, status: r.status };
}

function slug(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'equipe';
}

function lerEquipes(file) {
  const linhas = readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return linhas
    .map((l) => l.split(/[;,]/).map((c) => c.trim()))
    .filter(([equipe, repo]) => repo && !/^repo/i.test(repo))
    .map(([equipe, repositorio, ref]) => ({ equipe, repositorio, ref: ref || 'etapa-final' }));
}

function portaLivre(p) {
  return new Promise((ok) => {
    const s = createServer().once('error', () => ok(false)).once('listening', () => s.close(() => ok(true)));
    s.listen(p, '127.0.0.1');
  });
}

async function esperarInfo(url) {
  const fim = Date.now() + TEMPO_INFO_MS;
  while (Date.now() < fim) {
    try {
      const res = await fetch(`${url}/api/v1/info`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) return true;
    } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return false;
}

/** Override: tira container_name e portas de todos os serviços e publica só a API, em 127.0.0.1:<porta>. */
function escreverOverride(dir, servicos, api, alvo) {
  const linhas = ['services:'];
  for (const nome of servicos) {
    linhas.push(`  ${JSON.stringify(nome)}:`, '    container_name: !reset null');
    linhas.push(nome === api ? `    ports: !override ["127.0.0.1:${porta}:${alvo}"]` : '    ports: !reset []');
  }
  writeFileSync(join(dir, 'compose.avaliacao.yml'), `${linhas.join('\n')}\n`);
}

const csvCols = ['equipe', 'repositorio', 'ref', 'commit', 'aprovados', 'resultado', 'impressao_digital', 'observacoes', 'minutos'];
function gravarLinha(arquivo, linha) {
  if (!existsSync(arquivo)) writeFileSync(arquivo, `﻿${csvCols.join(';')}\n`);
  appendFileSync(arquivo, `${csvCols.map((c) => `"${String(linha[c] ?? '').replace(/"/g, '""')}"`).join(';')}\n`);
}

async function avaliar(eq) {
  const inicio = Date.now();
  const base = join(saida, slug(eq.equipe));
  const repo = join(base, 'repo');
  const out = join(base, 'resultado');
  rmSync(base, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const obs = [];
  const linha = { equipe: eq.equipe, repositorio: eq.repositorio, ref: eq.ref, aprovados: '', resultado: '', impressao_digital: '' };
  const projeto = `aval-${slug(eq.equipe)}`;
  let compose = null;

  try {
    let c = run('git', ['clone', '--depth', '1', '--branch', eq.ref, eq.repositorio, repo], { timeout: 300_000 });
    if (!c.ok) {
      obs.push(`ref "${eq.ref}" não encontrada; usado o branch padrão`);
      rmSync(repo, { recursive: true, force: true });
      c = run('git', ['clone', '--depth', '1', eq.repositorio, repo], { timeout: 300_000 });
      if (!c.ok) throw new Error(`não foi possível clonar o repositório: ${c.out.trim().split('\n').pop()}`);
    }
    linha.commit = run('git', ['-C', repo, 'rev-parse', '--short', 'HEAD']).out.trim();
    if (referencia.size) {
      const proprios = hashesJava(repo);
      const iguais = proprios.filter((x) => referencia.has(x.hash));
      linha.impressao_digital = `${iguais.length} de ${proprios.length} .java idênticos à referência`;
      writeFileSync(join(out, 'impressao-digital.txt'),
        iguais.map((x) => `${x.arquivo}  =  ${referencia.get(x.hash)}`).join('\n') || 'nenhum arquivo idêntico\n');
    } else {
      linha.impressao_digital = 'não verificada';
    }

    compose = ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'].find((f) => existsSync(join(repo, f)));
    if (!compose) throw new Error('repositório sem docker-compose na raiz');
    if (!existsSync(join(repo, '.env')) && existsSync(join(repo, '.env.example')) && copiarEnv) {
      copyFileSync(join(repo, '.env.example'), join(repo, '.env'));
      obs.push('.env copiado do .env.example');
    }

    const cfg = run('docker', ['compose', '-p', projeto, '-f', compose, 'config', '--format', 'json'], { cwd: repo });
    if (!cfg.ok) throw new Error(`docker compose config falhou: ${cfg.out.trim().split('\n').pop()}`);
    const servicos = JSON.parse(cfg.out.slice(cfg.out.indexOf('{'))).services;
    const nomes = Object.keys(servicos);
    const publicadas = (s) => (servicos[s].ports || []).map((p) => ({ alvo: Number(p.target), pub: Number(p.published) }));
    let api = nomes.find((s) => publicadas(s).some((p) => p.pub === MAPA_PORTA_API));
    if (!api) {
      api = nomes.find((s) => servicos[s].build && publicadas(s).length);
      obs.push(`API não publicada em ${MAPA_PORTA_API} (critério do Mapa)`);
    }
    if (!api) throw new Error('nenhum serviço da API com porta publicada no compose');
    const alvo = (publicadas(api).find((p) => p.pub === MAPA_PORTA_API) || publicadas(api)[0]).alvo;
    escreverOverride(repo, nomes, api, alvo);

    console.log(`  subindo o compose (serviço "${api}", porta interna ${alvo} → ${porta})…`);
    const up = run('docker', ['compose', '-p', projeto, '-f', compose, '-f', 'compose.avaliacao.yml', 'up', '-d', '--build'],
      { cwd: repo, timeout: TEMPO_BUILD_MS });
    writeFileSync(join(out, 'compose-up.log'), up.out);
    if (!up.ok) throw new Error('docker compose up falhou (veja compose-up.log)');

    const url = `http://localhost:${porta}`;
    if (!(await esperarInfo(url))) throw new Error(`a API não respondeu GET /api/v1/info em ${TEMPO_INFO_MS / 60_000} min`);

    console.log('  rodando a bancada…');
    const pw = run(playwright, ['test', '--project=rapido', '--output', join(out, 'test-results')], {
      cwd: here, timeout: 10 * 60_000,
      env: { API_URL: url, EQUIPE: eq.equipe, REPO: eq.repositorio.replace(/\.git$/, ''), SAIDA_DIR: out, PLAYWRIGHT_HTML_REPORT: join(out, 'playwright-report') },
    });
    writeFileSync(join(out, 'playwright.log'), pw.out);

    const jsonPath = join(out, 'resultado.json');
    if (!existsSync(jsonPath)) throw new Error('a bancada não terminou (veja playwright.log)');
    const res = JSON.parse(readFileSync(jsonPath, 'utf8'));
    linha.aprovados = `${res.passos.filter((p) => p.ok).length}/${res.passos.length}`;
    linha.resultado = res.resumo;
  } catch (err) {
    linha.resultado = `NÃO AVALIADA: ${err.message}`;
  } finally {
    if (compose) {
      writeFileSync(join(out, 'compose.log'), run('docker', ['compose', '-p', projeto, 'logs', '--no-color'], { cwd: repo }).out);
      run('docker', ['compose', '-p', projeto, '-f', compose, '-f', 'compose.avaliacao.yml', 'down', '-v', '--rmi', 'local', '--remove-orphans'],
        { cwd: repo, timeout: 300_000 });
    }
    linha.observacoes = obs.join(' · ');
    linha.minutos = ((Date.now() - inicio) / 60_000).toFixed(1);
  }
  return linha;
}

const equipes = lerEquipes(csvPath);
if (!equipes.length) {
  console.error(`Nenhuma equipe em ${csvPath}. Formato: equipe;repositorio;ref`);
  process.exit(1);
}
if (!existsSync(playwright)) {
  console.error('Playwright não instalado: rode "npm install" e "npx playwright install chromium" nesta pasta.');
  process.exit(1);
}
if (!(await portaLivre(porta))) {
  console.error(`A porta ${porta} está em uso. Escolha outra com --porta.`);
  process.exit(1);
}
mkdirSync(saida, { recursive: true });
const planilha = join(saida, 'resultados.csv');
rmSync(planilha, { force: true });
console.log(`Avaliando ${equipes.length} equipe(s). Saída: ${saida}` +
  (referencia.size ? ` · impressão digital com ${referencia.size} arquivos da referência` : ' · sem impressão digital (rode --gerar-referencia)'));

for (const [i, eq] of equipes.entries()) {
  console.log(`\n[${i + 1}/${equipes.length}] ${eq.equipe} — ${eq.repositorio} (${eq.ref})`);
  const linha = await avaliar(eq);
  gravarLinha(planilha, linha);
  console.log(`  ${linha.aprovados || '—'} · ${linha.resultado} · ${linha.impressao_digital || ''} · ${linha.minutos} min`);
}
console.log(`\nPronto. Planilha: ${planilha}`);
