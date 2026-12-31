'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return fs.readFile(await file.path(), 'utf8');
}

async function intro(page) {
  let mode = 'preview';
  // 课堂通知图片随便携包分发。用单像素 PNG 检查上传、重试和结果切换。
  await page.route('**/lesson-01/notice-*.png', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  }));
  await page.route('**/api/**', route => {
    if (mode === 'ocr') return route.fulfill({json: {text: '模拟通知：下午三点', count: 1}});
    if (mode === 'offline') return route.abort();
    if (mode === 'malformed') return route.fulfill({json: {}});
    if (mode === 'busy') return route.fulfill({status: 429, json: {detail: '模拟服务正在处理上次请求'}});
    if (mode === 'ok') return route.fulfill({json: [
      {id: 'image-demo', name: '模拟图片任务', kind: 'image', sample_count: 5},
      {id: 'text-demo', name: '模拟文本任务', kind: 'text', sample_count: 6}
    ]});
    return route.continue();
  });
  await page.route('**/materials.json', route => route.fulfill({json: []}));
  for (let number = 1; number <= 4; number++) {
    mode = 'preview';
    await page.click('[data-page=courses]');
    await page.click('[data-series=intro] [data-action=series-list]');
    await page.locator('.course-outline-card').nth(number - 1).locator('button').first().click();
    if (number === 1) {
      await page.locator('[data-action=step]').nth(1).click();
      const clean = page.locator('[data-action=ocr][data-key=clean]');
      const blur = page.locator('[data-action=ocr][data-key=blur]');
      const status = page.locator('#courseOCRStatus');
      await clean.click();
      await status.filter({hasText: /静态预览.*本机服务/}).waitFor();
      assert.equal(await page.locator('.course-ocr-card pre').count(), 0);
      mode = 'ocr';
      await clean.click();
      await status.filter({hasText: '识别完成'}).waitFor();
      assert.equal(await page.innerText('.course-ocr-card pre'), '模拟通知：下午三点');
      assert.equal(await blur.isDisabled(), true);
      await page.selectOption('[data-field=guess]', {index: 1});
      await blur.click();
      await page.locator('.course-ocr-card pre').nth(1).waitFor();
      await page.selectOption('[data-field=blur]', 'strong');
      assert.equal(await page.locator('.course-ocr-card pre').count(), 1);
      assert.equal(await page.innerText('[aria-label="清晰图识别结果"] pre'), '模拟通知：下午三点');

      await page.locator('[data-action=step]').nth(2).click();
      await page.click('[data-action=text-mode]');
      await page.fill('#courseVoiceText', '倒计时30秒');
      await page.click('[data-action=parse]');
      assert.equal(await page.innerText('#courseTimerValue'), '00:00');
      await page.click('[data-action=execute]');
      assert.match(await page.innerText('#courseTimerValue'), /^00:(30|29)$/);
      await page.click('[data-action=stop-timer]');
      assert.equal(await page.innerText('#courseTimerValue'), '00:00');
      continue;
    }
    if (number === 2) await page.click('[data-l2-action=step][data-value="2"]');
    const status = page.locator('#l' + number + 'Status');
    const refresh = page.locator('[data-l' + number + '-action=refresh]');
    await status.filter({hasText: /静态预览.*本机服务/}).waitFor();
    const name = page.locator('[data-l' + number + '-field=name]');
    if (number < 4) await name.fill('模拟草稿');
    mode = 'busy';
    await refresh.click();
    await status.filter({hasText: '模拟服务正在处理上次请求'}).waitFor();
    mode = 'offline';
    await refresh.click();
    await status.filter({hasText: /无法连接本机服务/}).waitFor();
    mode = 'malformed';
    await refresh.click();
    await status.filter({hasText: '列表格式有误'}).waitFor();
    mode = 'ok';
    await refresh.click();
    await status.filter({hasText: /已刷新/}).waitFor();
    assert.equal(await status.evaluate(n => n.classList.contains('error')), false);
    if (number < 4) assert.equal(await name.inputValue(), '模拟草稿');
    const field = ['selected', 'source', 'projectChoice'][number - 2];
    const options = page.locator('[data-l' + number + '-field=' + field + '] option');
    assert.deepEqual(await options.evaluateAll(nodes => nodes.map(n => n.value)), ['', 'image-demo']);
  }
}

async function linear(page) {
  // 只有误差图中的五条记录可以选择。切片图等静态示意图不应有隐藏按钮。
  assert.equal(await page.locator('[data-ml-point]').count(), 5);
  const point = page.locator('#mlErrorTable [data-ml-point="0"]');
  await point.press('Enter');
  assert.equal(await point.evaluate(node => node === document.activeElement), true);
  assert.match(await page.innerText('.ml-selected-error'), /记录1.*平方误差=4\.00/);
  await page.click('#mlErrorTable [data-ml-row="2"]');
  assert.match(await page.innerText('.ml-selected-error'), /记录3.*平方误差=1\.00/);

  const predict = page.locator('[data-ml-code=test]');
  const busy = () => page.getAttribute('#coursesPage', 'aria-busy');
  await predict.press('Control+Enter');
  assert.equal(await busy(), 'false', 'Ctrl+Enter 不应跳过预测');
  assert.match(await page.innerText('#mlStatus'), /请先填写并保存/);
  await page.fill('[data-ml-note="prediction.guess"]', '13 秒');
  const reason = page.locator('[data-ml-note="prediction.reason"]');
  await reason.fill('2 × 6 + 1');
  await page.click('[data-ml-action=note-save][data-note=prediction]');
  await predict.press('Control+Enter');
  assert.equal(await busy(), 'false', '保存预测后还需先运行公式格');
  assert.match(await page.innerText('#mlRunNotice-test'), /请先运行.*最小二乘/);

  for (const id of ['data', 'model', 'loss', 'slice', 'fit']) {
    await page.click('[data-ml-action=run][data-cell=' + id + ']');
    await page.locator('#mlCellState-' + id).filter({hasText: '运行完成'}).waitFor();
  }
  assert.equal(await page.isVisible('#mlRunNotice-test'), false);
  const model = page.locator('#mlCode-model');
  await model.fill((await model.inputValue()).replace('b = 1.0', 'b = 3.0'));
  await page.click('[data-ml-action=run][data-cell=loss]');
  assert.match(await page.innerText('#mlRunNotice-loss'), /请先运行.*直线/);
  assert.match(await page.innerText('#mlCellState-loss'), /已过期/);
  assert.doesNotMatch(await page.innerText('#mlCellState-fit'), /已过期/);
  assert.doesNotMatch(await page.innerText('#mlCellState-slice'), /已过期/);
  await predict.press('Control+Enter');
  assert.equal(await busy(), 'true');
  await page.click('[data-ml-action=stop]');
  await reason.fill('2 × 6 + 2');
  await predict.press('Control+Enter');
  assert.equal(await busy(), 'false', '修改预测后应重新保存');
  assert.match(await page.innerText('#mlStatus'), /请先填写并保存/);
}

async function machine(page) {
  await page.click('[data-page=courses]');
  await page.click('[data-series=machine] [data-action=series-list]');
  const lessons = page.locator('.ml-outline article');
  assert.equal(await lessons.count(), 20);
  for (let number = 1; number <= 20; number++) {
    const enter = lessons.nth(number - 1).locator('button').first();
    await enter.click();
    const back = page.locator('#coursesPage .course-lesson-top button').first();
    const attr = await back.evaluate(n => n.getAttributeNames().find(k => k.endsWith('-action')));
    const action = name => page.locator('[' + attr + '="' + name + '"]');
    const visual = name => page.locator('[' + attr.replace('-action', '-visual-action') + '="' + name + '"]');
    if (![4, 9, 10, 11, 18, 19, 20].includes(number)) {
      const progress = page.locator(number === 8 ? '#mlkVisualCalculation' : '#coursesPage [id$=VisualProgress]');
      const start = await progress.innerText();
      await visual('step').click();
      assert.notEqual(await progress.innerText(), start);
      if (number === 8) assert.match(await progress.innerText(), /0\.82；d≈0\.906/);
      await visual(number === 8 ? 'restart' : 'reset').click();
      assert.equal(await progress.innerText(), start);
    }
    if (number === 4) await linear(page);
    if (number === 10) {
      await page.click('[data-mll10-demo-action=step]');
      assert.match(await page.innerText('#mll10AnimationLoss'), /0\.63105/);
      await page.click('[data-mll10-demo-action=animation-reset]');
      assert.match(await page.innerText('#mll10AnimationProgress'), /0 \/ 300/);
    }
    if (number === 11) {
      await page.press('#mlm11ThresholdSlider', 'End');
      assert.match(await page.innerText('#mlm11SelectedMessage'), /55% < .*FN/);
      await visual('reset').click();
      assert.match(await page.innerText('#mlm11SelectedMessage'), /55% ≥ .*TP/);
    }
    const editors = page.locator('#coursesPage .ml-code-editor');
    const marker = '# 模拟修改 ' + number;
    await editors.first().fill(marker + '\n' + await editors.first().inputValue());
    const answers = page.locator('#coursesPage textarea[id*="Answer-"]');
    assert.equal(await answers.count(), 3);
    await action('reflection-save').click();
    assert.equal(await answers.first().getAttribute('aria-invalid'), 'true');
    const responses = [1, 2, 3].map(n => '模拟记录 ' + number + '-' + n);
    for (const [i, response] of responses.entries()) await answers.nth(i).fill(response);
    await action('reflection-save').click();
    const txt = await download(page, action('notes-download'));
    const notebook = JSON.parse(await download(page, action('download')));
    assert.equal(notebook.nbformat, 4);
    const code = notebook.cells.filter(c => c.cell_type === 'code').map(c => c.source.join(''));
    const source = await editors.evaluateAll(nodes => nodes.map(n => n.value));
    assert.deepEqual(code, source);
    const markdown = notebook.cells.filter(c => c.cell_type === 'markdown').map(c => c.source.join('')).join('\n');
    for (const response of responses) {
      assert.ok(txt.includes(response));
      assert.ok(markdown.includes(response));
    }
    await back.click();
    await enter.click();
    assert.equal(await answers.first().inputValue(), responses[0]);
    assert.equal(await editors.first().inputValue(), source[0]);
    await back.click();
  }
}

module.exports = async function check(browser, url) {
  const context = await browser.newContext({viewport: {width: 1366, height: 850}, reducedMotion: 'reduce'});
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    // 仅验证课堂交互。前置格立即完成，新记录格保持运行以便验证中止操作。
    await page.route('**/course-python-worker.js*', route => route.fulfill({
      contentType: 'application/javascript', body: `self.onmessage = ({data}) => {
        if (!data.code.includes('test_prediction')) postMessage({type: 'complete', id: data.id});
      };`
    }));
    await page.goto(url);
    await intro(page);
    await machine(page);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
};
