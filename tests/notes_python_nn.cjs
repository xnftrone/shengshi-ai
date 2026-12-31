'use strict';

const assert = require('node:assert/strict');
const {units} = require('../static/nn-troubleshoot-core.js');

module.exports = function verify(results) {
  for (const {file, number, id, stdout, stderr, images} of results) {
    const label = file + ':' + id;
    const setup = id === 'functions' || id === 'helper' ||
      (id === 'data' && [4, 5, 6].includes(number));
    assert.equal(Boolean(stdout.trim()), !setup, label);
    assert.equal(stderr.trim(), '', label);
    assert.equal(images, 0, label);
    assert.doesNotMatch(stdout, /np\.float64\(/, label);
  }
  const output = (number, id) => results.find(r => r.number === number && r.id === id).stdout;
  assert.match(output(6, 'forward'), /隐藏输出与分数：\s*\[1\. 1\. 0\.\] 1\.0/);
  assert.match(output(6, 'update'), /0\.784809 0\.242315/);
  const rows = output(8, 'scale').split('\n');
  for (const [i, scale] of [1, 100].entries()) {
    const change = Number(rows[i].trim().split(/\s+/).at(-1));
    assert.ok(Math.abs(change - units(scale).scoreChange) < 1e-9, rows[i]);
  }
  assert.match(output(9, 'restore'), /恢复轮次与验证损失：\s*190 0\.253815/);
  assert.match(output(17, 'sample'), /'运动会': 0\.6543/);
};

async function rerun(page, prefix, id) {
  const button = page.locator('#' + prefix + 'Cell-' + id + ' button[data-cell="' + id + '"]');
  await button.click();
  await button.and(page.locator(':enabled')).waitFor();
  assert.match(await page.innerText('#' + prefix + 'CellState-' + id), /^\[\d+\] 运行完成$/);
}

module.exports.after = async (page, number, cell) => {
  if (number === 12 && cell.id === 'test') {
    const original = (await page.textContent('#nnct12Output-test')).trim();
    assert.match(original, /准确率：\s*60 /);
    // Changing the helper triggers its automatic execution before the first main cell.
    const functions = page.locator('#nnct12Code-functions');
    await functions.fill(await functions.inputValue() + '\n# rerun');
    await page.fill('#nnct12Code-data', 'epochs, alpha = 1, 0.2');
    await rerun(page, 'nnct12', 'data');
    assert.match(await page.innerText('#nnct12Status'), /本格已运行完成/);
    assert.match(await page.innerText('#nnct12CellState-train'), /已过期/);
    await rerun(page, 'nnct12', 'train');
    await rerun(page, 'nnct12', 'test');
    const repeated = await page.textContent('#nnct12Output-test');
    assert.match(repeated, /已验收/);
    assert.ok(repeated.includes(original), 'The locked test result must survive retraining');
  }
  if (number === 20 && cell.id === 'generate') {
    const output = page.locator('#nnd20Output-generate');
    const original = await output.textContent();
    const trained = await page.innerText('#nnd20CellState-learn');
    await page.fill('#nnd20Code-generate', cell.code.replace('17, 64', '18, 64'));
    await rerun(page, 'nnd20', 'generate');
    assert.equal(await page.innerText('#nnd20CellState-learn'), trained);
    const changed = await output.textContent();
    assert.match(changed, /模型累计更新次数：\s*1600/);
    assert.notEqual(changed.split('生成点前5个：')[1], original.split('生成点前5个：')[1]);
    await page.fill('#nnd20Code-generate', cell.code);
    await rerun(page, 'nnd20', 'generate');
    assert.equal(await output.textContent(), original, 'Same model and seed must reproduce the points');
  }
};
