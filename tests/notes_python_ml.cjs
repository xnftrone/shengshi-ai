'use strict';

const assert = require('node:assert/strict');

module.exports = function verify(results) {
  const outputs = new Map();
  for (const {file, number, id, stdout, stderr, images} of results) {
    const label = file + ':' + id;
    assert.ok(stdout.trim(), label + ' produced no output');
    assert.equal(stderr.trim(), '', label);
    assert.doesNotMatch(stdout, /np\.float64\(|\b(?:nan|inf)\b/i, label);
    const plot = file === 'ml-linear-content.js' && ['outlier', 'curve'].includes(id);
    assert.equal(images, plot ? 1 : 0, label);
    outputs.set(number + '.' + id, stdout.trim());
  }
  assert.equal(outputs.size, 87);
  assert.match(outputs.get('1.check'), /新记录正确数： 3 \/ 4/);
  assert.match(outputs.get('2.csv'), /练习表形状： \(6, 4\)/);
  assert.match(outputs.get('3.fill'), /40\.0 8 2/);
  assert.equal(outputs.get('3.pipeline-extra'), outputs.get('3.new').split('\n没有标签')[0]);
  assert.match(outputs.get('4.library'), /与自己实现是否一致： True/);
  assert.match(outputs.get('4.test'), /本批新记录MSE：0\.280000/);
  assert.match(outputs.get('5.data'), /4\.4 -12\.8 -4\.0/);
  assert.match(outputs.get('6.compare'), /3 次：训练MSE 0\.218525 验证MSE 0\.028112/);
  assert.match(outputs.get('7.more'), /2次、20条：验证MSE 0\.096894/);
  assert.match(outputs.get('7.test'), /测试MSE： 0\.101114/);
  assert.match(outputs.get('8.new'), /选中K： 5 .*需要浇水/);
  assert.match(outputs.get('9.bayes'), /57\.1%\s+与直接计数相同： True/);
  assert.match(outputs.get('10.validate'), /正确条数： 0\.5 8 \/ 10/);
  assert.match(outputs.get('11.compare'), /1\.0 0 10 0 90\s+精确率 \/ 召回率： None 0\.0/);
  assert.match(outputs.get('12.train'), /实际深度 \/ 叶子数： 3 5/);
  assert.match(outputs.get('13.vote'), /逐树平均： \[0\.32 0\.68\]\s+工具核对： \[0\.32 0\.68\]/);
  assert.match(outputs.get('14.predict'), /工具核对： \[0\.04423\d* 0\.95576\d*\]/);
  // The lesson and the browser use scikit-learn 1.6.1. Newer releases can differ.
  for (const {kernel, model} of require('../static/ml-svm-content').reference.rings) {
    assert.ok(outputs.get('15.kernel').includes(kernel + ' ' + model.validCorrect + ' / 16'), kernel);
  }
  assert.match(outputs.get('16.check'), /20\.75 20\.75/);
  assert.match(outputs.get('17.restore'), /保留变化的比例： 96\.8%/);
  assert.match(outputs.get('18.train'), /坐标 验证正确： 10 \/ 27\s+距离平方 验证正确： 27 \/ 27/);
  assert.match(outputs.get('19.pipeline'), /第3折：60条训练、30条验证/);
  assert.match(outputs.get('19.select'), /选中的K： 5/);
  assert.match(outputs.get('19.test'), /独立测试正确： 25 \/ 30/);
  assert.match(outputs.get('20.method'), /\[1, 3, 5\].*StandardScaler.*KNeighborsClassifier.*StratifiedKFold/s);
  assert.match(outputs.get('20.record'), /选中的K： 5\s+平均验证准确率： 91\.1%\s+独立测试： 25 \/ 30 83\.3%/);
};

module.exports.prepare = async (page, number, cell) => {
  if (cell.id !== 'test') return;
  if (Number(number) === 4) {
    await page.fill('[data-ml-note="prediction.guess"]', '15.6 秒');
    await page.fill('[data-ml-note="prediction.reason"]', '2.2 × 6 + 2.4');
    await page.click('[data-ml-action=note-save][data-note=prediction]');
  }
  if (Number(number) === 7) await page.click('[data-mlf-action=open-test]');
};

// Exercise the editable parameters and restore the defaults before the next cell.
module.exports.after = async (page, number, cell) => {
  const change = {
    '3.pipeline-extra': ['strategy="mean"', 'strategy="constant", fill_value=30', /\n\s*\[0\.25\s+0\.8/],
    '7.more': ['chosen_degree = 2', 'chosen_degree = 9', /9次、20条：验证MSE 0\.16036/],
    '19.pipeline': ['n_splits=3', 'n_splits=2', /第2折：45条训练、45条验证\s*$/]
  }[number + '.' + cell.id];
  if (!change) return;
  const [from, to, expected] = change;
  const run = page.locator('button[data-cell="' + cell.id + '"]');
  const card = page.locator('.ml-code-card').filter({has: run});
  const output = card.locator('.ml-code-output');
  const initial = await output.textContent();
  async function rerun(source) {
    await card.locator('textarea.ml-code-editor').fill(source);
    await run.click();
    await page.locator('#coursesPage[aria-busy=false]').waitFor();
    assert.match(await card.locator('.ml-cell-state').innerText(), /^\[\d+\] 运行完成$/);
    return output.textContent();
  }
  assert.match(await rerun(cell.code.replace(from, to)), expected);
  assert.equal(await rerun(cell.code), initial);
};
