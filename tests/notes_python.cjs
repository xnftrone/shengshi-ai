// Run the published editors in Chrome. No stubbed workers or Python responses.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const site = 'http://127.0.0.1:' + Number(process.argv[2] || 8010);
const catalog = {ml: ['machine', 87], nn: ['neural', 67], rl: ['decision', 60]};
const assets = path.join(__dirname, '..', 'static');

async function runLesson(browser, series, lesson, verify) {
  const {file, number, cells} = lesson;
  const page = await browser.newPage({reducedMotion: 'reduce'});
  const results = [], errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.url().includes('/vendor/pyodide-') && !response.ok()) {
      errors.push(response.status() + ' ' + response.url());
    }
  });
  try {
    await page.goto(site + '/#' + series + 'Outline');
    const row = page.locator('#coursesPage .ml-outline article').nth(number - 1);
    await row.locator('button').first().click();
    const cards = page.locator('#coursesPage .ml-code-card');
    await cards.first().waitFor({state: 'attached'});
    assert.equal(await cards.count(), cells.length, file);
    for (const cell of cells) {
      const label = file + ':' + cell.id;
      const run = page.locator('button[data-cell="' + cell.id + '"]');
      const card = cards.filter({has: run});
      const editor = card.locator('textarea.ml-code-editor');
      assert.equal(await editor.inputValue(), cell.code, label + ' editor changed');
      await verify.prepare?.(page, number, cell);
      if (!await run.isVisible()) {
        const section = page.locator('details:not([open])').filter({has: run});
        await section.locator('summary').first().click();
      }
      await run.click();
      const state = card.locator('.ml-cell-state');
      await state.filter({hasText: /运行完成|运行失败|已停止|超时/}).waitFor({timeout: 200000});
      const status = await state.innerText();
      const output = card.locator('.ml-code-output');
      if (!status.includes('运行完成') || status.includes('过期')) {
        throw Error([label, status, (await output.innerText()).slice(-800), ...errors].join('\n'));
      }
      const value = await output.evaluate(async node => {
        const text = selector => Array.from(node.querySelectorAll(selector), e => e.textContent).join('');
        const images = [...node.querySelectorAll('img')];
        for (const image of images) {
          await image.decode();
          if (!image.src.startsWith('data:image/png;base64,') || image.naturalWidth < 2 || image.naturalHeight < 2) {
            throw Error('Invalid Python chart');
          }
        }
        return {stdout: text('pre:not(.ml-python-error)'), stderr: text('pre.ml-python-error'), images: images.length};
      });
      results.push({file, number, id: cell.id, ...value});
      await verify.after?.(page, number, cell);
    }
    assert.deepEqual(errors, [], file);
    return results;
  } finally {
    await page.close();
  }
}

async function runSeries(browser, key) {
  const [series, count] = catalog[key];
  const verify = require('./notes_python_' + key + '.cjs');
  const lessons = fs.readdirSync(assets)
    .filter(file => file.startsWith(key + '-') && file.endsWith('-content.js'))
    .map(file => ({file, ...require(path.join(assets, file))}))
    .sort((a, b) => a.number - b.number);
  assert.deepEqual(lessons.map(l => Number(l.number)), Array.from({length: 20}, (_, i) => i + 1));
  const results = [];
  for (const lesson of lessons) {
    const rows = await runLesson(browser, series, lesson, verify);
    results.push(...rows);
    console.log(lesson.file, rows.length, 'cells OK');
  }
  assert.equal(results.length, count, series);
  verify(results);
  console.log(series + ': ' + count + ' Python cells passed in Chrome');
}

async function main() {
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    for (const key of process.argv[3] ? [process.argv[3]] : ['runtime', ...Object.keys(catalog)]) {
      if (key === 'runtime') await require('./notes_python_runtime.cjs')(browser, site);
      else await runSeries(browser, key);
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
