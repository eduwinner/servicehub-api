// Ciclo completo do ServiceHub dirigido pela bancada: cada passo vira um test.step no relatório,
// então o professor vê exatamente onde a API da equipe deixou de cumprir o contrato.
import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const API_URL = process.env.API_URL || 'http://localhost:8090';
const EQUIPE = process.env.EQUIPE || '';
const REPO = process.env.REPO || 'https://github.com/eduwinner/servicehub-api';
// pasta onde gravar relatorio-bancada.pdf e resultado.json (usada pelo avaliar.mjs)
const SAIDA_DIR = process.env.SAIDA_DIR || '';

test('ciclo completo do contrato ServiceHub', async ({ page }, testInfo) => {
  const ritmo = testInfo.project.metadata.ritmo;
  const query = new URLSearchParams({ api: API_URL, equipe: EQUIPE, ritmo });

  await test.step(`abrir a bancada apontando para ${API_URL}`, async () => {
    await page.goto(`/?${query}`);
    await expect(page.getByTestId('base-url')).toHaveValue(API_URL);
  });

  await test.step('executar o ciclo completo', async () => {
    await page.getByTestId('run-all').click();
    await expect(page.locator('body')).toHaveAttribute('data-run', /^(ok|fail)$/, { timeout: 150_000 });
  });

  const steps = page.locator('[data-testid^="step-"]');
  const count = await steps.count();
  for (let i = 0; i < count; i++) {
    const step = steps.nth(i);
    const title = (await step.locator('.step-title').textContent()).trim();
    await test.step(`${i + 1}. ${title}`, async () => {
      const state = await step.getAttribute('data-state');
      if (state !== 'ok') {
        await step.locator('.step-main').click();
        const verdict = await page.getByTestId('verdict').textContent().catch(() => '');
        await testInfo.attach(`passo ${i + 1} — ${title}`, {
          body: `${await page.getByTestId('request-line').textContent()}\n\n${verdict}\n\n` +
            `${await page.getByTestId('response-line').textContent()}\n${await page.getByTestId('response-body').textContent()}`,
          contentType: 'text/plain',
        });
      }
      expect.soft(state, `${title}: ${state === 'skipped' ? 'não executado (passo anterior falhou)' : 'veja o anexo'}`)
        .toBe('ok');
    });
  }

  await test.step('gerar o relatório em PDF', async () => {
    if (!EQUIPE) await page.getByTestId('team').fill('Conferência automática');
    await page.getByTestId('repo').fill(REPO);
    await page.evaluate(() => { window.print = () => { window.__printed = true; }; });
    await page.getByTestId('pdf-report').click();
    expect(await page.evaluate(() => window.__printed)).toBe(true);
    const report = page.getByTestId('print-report');
    await expect(report).toContainText(API_URL);
    await expect(report).toContainText(await page.getByTestId('summary').textContent());
    await expect(report.locator('tbody tr')).toHaveCount(count);
    // headless: anexa o PDF de verdade ao relatório do Playwright (page.pdf não existe com janela)
    if (testInfo.project.use.headless !== false) {
      await page.emulateMedia({ media: 'print' });
      const pdf = await page.pdf({ format: 'A4' });
      await page.emulateMedia({ media: 'screen' });
      await testInfo.attach('relatorio-bancada.pdf', { body: pdf, contentType: 'application/pdf' });
      if (SAIDA_DIR) await writeFile(join(SAIDA_DIR, 'relatorio-bancada.pdf'), pdf);
    }
  });

  // avaliar.mjs lê este arquivo para montar a planilha de resultados
  if (SAIDA_DIR) {
    const resultado = await page.evaluate(() => ({
      resumo: document.querySelector('#summary').textContent,
      passos: STEPS.map((s, i) => {
        const r = results.get(s.id);
        return { n: i + 1, titulo: s.title, ok: r ? r.ok : null, status: r && r.response ? r.response.status : null,
          motivo: r && !r.ok ? r.message : null, corpo: r && r.response ? r.response.text : null };
      }),
      usuarios: { prestador: ctx.providerEmail, cliente: ctx.clientEmail },
    }));
    await writeFile(join(SAIDA_DIR, 'resultado.json'), JSON.stringify(resultado, null, 2));
  }

  await test.step('resultado', async () => {
    await expect(page.getByTestId('summary')).toContainText('contrato atendido');
  });
});
