# Bancada ServiceHub

Ferramenta do professor para validar, ao vivo e em sala, a API ServiceHub de cada equipe. Ela executa o ciclo completo do **Mapa de Construção** e confere status codes e campos do contrato em 15 passos:

| Grupo | Passos |
|---|---|
| Conexão | API no ar (`GET /api/v1/info`) |
| Cadastro e login | cadastrar prestador, cadastrar cliente, login de cada um |
| Ciclo do serviço | prestador publica serviço → cliente contrata (PENDING) → prestador aceita → inicia → conclui → cliente avalia → avaliações públicas |
| Contrato de segurança e erros | sem token = 401, cliente publicando serviço = 403, ordem concluída voltando a PENDING = 409 (todos em ProblemDetail) |

> **Alunos:** o passo a passo para rodar a bancada contra a sua API e enviar o relatório em PDF está em [docs/alunos/bancada.md](../docs/alunos/bancada.md).

## Pré-requisitos

- Node.js 18 ou superior.
- A API da equipe rodando (`docker compose up -d --build` no projeto do aluno).
- **CORS liberado para `http://localhost:5173`** na API do aluno (exigência do Mapa, seções 5 e 12). Sem isso, o navegador bloqueia as chamadas e a bancada mostra "Sem resposta".

## Uso manual (tela no projetor)

```bash
cd frontend
npm run bancada          # abre em http://localhost:5173
```

Informe a equipe e a URL da API (padrão `http://localhost:8090`), escolha o ritmo **Apresentação** e clique em **Executar ciclo completo**. Clique em qualquer passo para ver a requisição e a resposta. **Gerar PDF** monta um relatório e abre a impressão do navegador para salvar como PDF. O relatório traz aluno, repositório, URL, data, os 15 passos, a resposta do `/api/v1/info`, as respostas de erro, os usuários criados e a linha pronta para o `equipes.csv`. Exige "Equipe ou aluno" e um link `https://github.com/...` no campo do repositório. **Copiar relatório** gera um resumo em texto para colar no AVA ou na planilha de notas.

Atalhos pela URL: `http://localhost:5173/?api=http://localhost:8090&equipe=Grupo%203&ritmo=rapido`.

## Uso com Playwright (automático, ao vivo)

Instale uma vez:

```bash
cd frontend
npm install
npx playwright install chromium   # só se o navegador ainda não estiver instalado
```

Rodar contra a API de uma equipe (PowerShell):

```powershell
$env:API_URL = "http://localhost:8090"; $env:EQUIPE = "Grupo 3"
npm run aovivo      # navegador visível, ritmo de apresentação
npm run teste       # sem janela, rápido (conferência)
npm run relatorio   # abre o relatório HTML com cada passo e os anexos das falhas
```

No Git Bash ou Linux: `API_URL=http://localhost:8090 EQUIPE="Grupo 3" npm run aovivo`.

Cada passo vira uma etapa no relatório do Playwright; quando algo falha, a etapa traz anexada a requisição, a resposta e o motivo (por exemplo, "Esperado 201, recebido 400" ou "o erro deveria vir como application/problem+json").

## Correção pelos PDFs entregues (professor)

Baixe do AVA os PDFs gerados pela bancada para uma pasta e rode, com o Docker Desktop aberto:

```bash
npm run corrigir -- "C:\caminho\da\pasta-dos-pdfs"
```

O script:

1. lê cada PDF e extrai o aluno, o link do repositório e o resultado que o aluno declarou. O link vem da linha `equipe;repositório;ref` do fim do PDF; se ela faltar, do campo "Repositório" ou do primeiro link do GitHub no texto, com ou sem `https://`. PDF só com imagem (print de tela) não tem texto e vai para a coluna `revisar`, para ler o link à mão;
2. roda a avaliação em lote (seção seguinte) uma vez por repositório, mesmo que vários alunos da equipe tenham enviado PDF;
3. compara os `.java` **linha a linha** com o projeto de referência (`../src`) e entre todas as equipes. Arquivos de mesmo nome com 90% ou mais de linhas iguais contam como cópia. Linhas curtas e genéricas, como `}`, `@Override` e `return x;`, ficam fora da conta;
4. grava `avaliacao/correcao.csv`, uma linha por PDF, com o commit avaliado, o resultado declarado, a sua execução, a **nota sugerida** (nota máxima × passos aprovados na sua execução ÷ 15) e a coluna **revisar**.

A coluna `revisar` aponta:

- PDF sem link, só com imagem ou que não veio da bancada;
- repositório que não subiu;
- **divergência** entre o PDF do aluno e a sua execução;
- **cópia da referência**;
- **código igual ao de outra equipe**.

A nota sugerida aparece mesmo quando há marcação: a decisão é sua. Cada pasta de equipe traz `plagio.txt` com os pares de arquivos e a porcentagem.

Opções:

- `--nota-max 25`: nota máxima;
- `--limite 0.9`: porcentagem de linhas iguais para um arquivo contar como cópia;
- `--min-arquivos 3`: quantos arquivos copiados levam a marcar para revisão;
- `--referencia-src ../src`: onde está o código de referência;
- também aceita `--porta`, `--copiar-env` e `--saida` da avaliação em lote.

## Avaliação em lote dos repositórios (professor)

Roda a bancada contra o **código do GitHub** de cada equipe, não contra a máquina do aluno. Assim a nota não depende de um PDF que o aluno poderia ter gerado com outra API.

1. Crie `frontend/equipes.csv` (fica fora do Git), uma linha por equipe, no formato de `equipes.exemplo.csv`:

   ```text
   equipe;repositorio;ref
   Grupo 1 - Ana e Pedro;https://github.com/usuario/servicehub-grupo1.git;etapa-final
   ```

   `ref` é a tag ou o branch; vazio = `etapa-final`.
2. Com o Docker Desktop aberto e o Playwright instalado (`npm install`), rode `npm run avaliar`.

Para cada equipe, o script:
- clona o repositório na ref; se a tag não existir, usa o branch padrão e anota;
- sobe o compose da equipe com outro nome de projeto, sem `container_name` e com só a API publicada em `127.0.0.1:18090`, para não colidir com outros containers da máquina;
- espera o `GET /api/v1/info` responder, roda a bancada e derruba tudo, inclusive volumes.

Os resultados ficam em `frontend/avaliacao/`:
- `resultados.csv`: uma linha por equipe, com commit, aprovados, resumo, impressão digital e observações; uma nova rodada substitui só as linhas das equipes da lista e mantém as demais, então dá para reavaliar uma equipe sem perder as outras;
- uma pasta por equipe, com `relatorio-bancada.pdf`, `resultado.json`, os logs do compose e o relatório do Playwright.

Opções:
- `--porta 18090`: outra porta local.
- `--copiar-env`: copia o `.env.example` quando a equipe não versionou valores padrão. O Mapa pede que o compose suba sem passo manual, então a cópia fica anotada nas observações.
- `--referencia arquivo.txt`: lista de hashes dos `.java` da referência. Por padrão, o script usa `docs/ensino/gabaritos/impressao-digital-referencia.txt`, que é ignorado pelo Git e não vai para o repositório público.

**Impressão digital.** A coluna `impressao_digital` conta quantos `.java` da equipe são idênticos aos da referência. A comparação ignora pacote, imports, comentários e formatação, e deixa de fora os arquivos pequenos. Cada pasta de equipe traz a lista dos arquivos iguais em `impressao-digital.txt`. Gere ou atualize a lista de hashes no projeto de referência com:

```bash
node avaliar.mjs --gerar-referencia ../src
```

Não se compara o texto das mensagens de erro, porque o Mapa e as apostilas mostram as mesmas mensagens e daria falso positivo. Mesmo assim, o PDF traz o corpo das respostas de erro (passos 13 a 15), para conferência manual.

## Como os dados de teste são gerados

Cada execução cria um prestador e um cliente novos com e-mails únicos (`prestador.<marca-de-tempo>@bancada.servicehub`), senha `Senha123`. Por isso o ciclo pode ser repetido quantas vezes for preciso contra o mesmo banco.
