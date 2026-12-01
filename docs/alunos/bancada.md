# Bancada de testes: como rodar e enviar o PDF

> Versão em PDF deste guia, boa para ler no celular: [Bancada.pdf](Bancada.pdf).

A bancada é a mesma ferramenta que o professor usaria na apresentação. Ela roda o ciclo completo do Mapa de Construção contra a **sua** API, em 15 passos:

| Grupo | Passos |
|---|---|
| Conexão | 1. API no ar (`GET /api/v1/info`) |
| Cadastro e login | 2 a 5. Cadastrar prestador e cliente, login de cada um |
| Ciclo do serviço | 6 a 12. Prestador publica serviço, cliente contrata (PENDING), prestador aceita, inicia e conclui, cliente avalia, avaliações públicas |
| Segurança e erros | 13 a 15. Sem token = 401, cliente publicando serviço = 403, ordem concluída voltando a PENDING = 409, todos em ProblemDetail |

Você vai rodar a bancada no seu computador e enviar no AVA o relatório em PDF que ela gera.

## O que você precisa

- **Git**, para baixar a bancada (ou baixe o ZIP pelo GitHub, ver passo 2).
- **Node.js 18 ou superior**. Para conferir, rode `node -v` no terminal. Se não tiver, instale a versão LTS em [nodejs.org](https://nodejs.org).
- **Docker Desktop** aberto, para subir a sua API.
- A sua API com **CORS liberado para `http://localhost:5173`**. É uma exigência do Mapa: sem isso, o navegador bloqueia as chamadas da bancada.

## Passo a passo

### 1. Suba a sua API

Na pasta do **seu** projeto:

```bash
docker compose up -d --build
```

Espere os containers subirem e abra `http://localhost:8090/api/v1/info` no navegador. Se aparecer o JSON de informações da API, pode seguir.

### 2. Baixe a bancada

Em outra pasta (fora do seu projeto):

```bash
git clone https://github.com/eduwinner/servicehub-api.git
```

Sem Git: abra [github.com/eduwinner/servicehub-api](https://github.com/eduwinner/servicehub-api), clique em **Code › Download ZIP** e descompacte. Você só vai usar a pasta `frontend`.

### 3. Inicie a bancada

```bash
cd servicehub-api/frontend
node serve.mjs
```

Deve aparecer `Bancada ServiceHub em http://localhost:5173`. Não precisa de `npm install`. Deixe esse terminal aberto enquanto usa a bancada; para encerrar, aperte `Ctrl+C`.

### 4. Abra a bancada no navegador

Acesse **http://localhost:5173** e preencha o topo da página:

| Campo | O que colocar |
|---|---|
| Equipe ou aluno | Seu **nome completo** e o nome da equipe |
| Repositório no GitHub | O link do repositório do seu projeto, por exemplo `https://github.com/seu-usuario/servicehub` |
| URL da API | `http://localhost:8090` (troque só se a sua API usa outra porta) |
| Ritmo | **Rápido** |

### 5. Rode o ciclo

Clique em **Executar ciclo completo** e espere terminar. Cada passo fica verde (aprovado) ou vermelho (falhou).

O resultado esperado, acima da lista de passos, é:

> **15 de 15 aprovados · contrato atendido**

Se algum passo falhar:

1. Clique no passo vermelho. O painel da direita mostra a requisição que a bancada enviou, a resposta da sua API e o motivo da falha (por exemplo, "Esperado 201, recebido 400").
2. Corrija a API, suba de novo (`docker compose up -d --build`) e clique em **Reiniciar**.
3. Rode o ciclo outra vez. Cada execução cria usuários novos, então pode repetir quantas vezes precisar, sem limpar o banco.

### 6. Gere o PDF e envie

1. Confira se o seu nome e o link do repositório estão preenchidos. Sem eles, a bancada não gera o PDF.
2. Clique em **Gerar PDF**, no topo da página, ao lado de **Reiniciar**. O botão só aparece quando o ciclo completo termina.
3. Na janela de impressão, escolha o destino **Salvar como PDF** e salve o arquivo.
4. Envie o PDF no AVA no dia da 3ª V.A.

O PDF traz o seu nome, o link do repositório, a URL da API, a data e a hora da execução, o resultado de cada um dos 15 passos (com o motivo das falhas), a resposta do `GET /api/v1/info` da sua API e os usuários que a bancada criou no seu banco. O professor pode conferir esses usuários no banco da sua API.

Não edite o PDF: envie o arquivo como a bancada gerou. Se nem todos os passos passarem, envie mesmo assim, porque o que funcionou também é avaliado.

## Como o professor confere

Além do seu PDF, o professor roda a mesma bancada contra o **código do seu repositório no GitHub**, na tag `etapa-final`. Por isso:

- deixe o repositório **público** ou adicione o professor (`eduwinner`) como colaborador. Sem acesso, o repositório não pode ser clonado e a entrega fica sem avaliação;
- crie e envie a tag `etapa-final` no commit da versão final (`git tag -a etapa-final -m "versão final"` e `git push origin etapa-final`);
- o `docker compose up -d --build` precisa subir a API e o banco **sem passo manual**, num computador que só tem o seu repositório clonado (nada de `.env` que só existe na sua máquina);
- a API precisa responder na porta 8090, como pede o Mapa.

Se o resultado da execução do professor for diferente do seu PDF, vale o da execução do professor.

## Problemas comuns

| O que aparece | Causa provável | O que fazer |
|---|---|---|
| "Sem resposta" em todos os passos | API fora do ar, URL errada ou CORS sem `http://localhost:5173` | Abra `/api/v1/info` no navegador; confira a porta e a configuração de CORS |
| Passo 1 falha com 404 | `GET /api/v1/info` não existe na sua API | Implemente a rota conforme o Mapa |
| Cadastro falha com 400 | Nomes de campos diferentes do Mapa | Compare a requisição da bancada com o seu DTO |
| Passos 13 a 15 falham com "deveria vir como application/problem+json" | O erro não está no formato ProblemDetail | Responda os erros como ProblemDetail (RFC 9457), como pede o Mapa |
| `node` não é reconhecido | Node.js não instalado ou terminal aberto antes da instalação | Instale o Node.js LTS e abra um terminal novo |
| Porta 5173 em uso | Outro programa usando a porta (por exemplo, um projeto Vite) | Feche o outro programa. Mantenha a 5173, que é a origem liberada no CORS da sua API |
