'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const workshopPage = require('./workshop_page.cjs');

module.exports = (browser, url) => workshopPage(browser, url, async ({page, idle, click, choose, button, remove}) => {
  await choose('[data-kind=sentiment]');
  const name = '四类课堂情感回归';
  await page.fill('#workshopName', name);
  const box = label => page.getByLabel(label + ' 的训练文本', {exact: true});
  const add = label => click(box(label).locator('..').getByText('添加文本样本', {exact: true}));
  const texts = {开心: '开心快乐', 难过: '非常伤心', 生气: '气死我了', 中性: '这是一张课表'};
  for (const [label, sentence] of Object.entries(texts)) {
    await box(label).fill([1, 2, 3, 4, 5].map(i => sentence + '星期' + i).join('\n'));
  }
  await click('#createDatasetButton');
  const id = await page.inputValue('#workshopDatasetList');
  assert.ok(id);
  const details = async () => (await page.request.get(url + '/api/workshop/datasets/' + id)).json();
  let posted = 0;
  const samples = '**/api/workshop/datasets/' + id + '/samples';
  await page.route(samples, route => ++posted === 2 ?
    route.fulfill({status: 503, body: '<p>busy</p>'}) : route.continue(), {times: 2});
  await add('开心');
  assert.equal((await details()).classes.flatMap(c => c.samples).length, 1);
  assert.equal((await box('开心').inputValue()).split('\n').length, 4);
  assert.match(await box('生气').inputValue(), /气死我了星期5/);
  for (const label of Object.keys(texts)) await add(label);
  assert.equal((await details()).classes.flatMap(c => c.samples).length, 20);
  assert.equal(await page.innerText('#workshopSampleStatus'), '20 个样本');

  const train = () => click('#trainWorkshopButton');
  const status = () => page.innerText('#workshopModelStatus');
  const output = () => page.innerText('#workshopOutput');
  const scores = page.locator('#workshopPredictionBars .tm-prediction');
  const trainUrl = '**/api/workshop/datasets/' + id + '/train';
  await page.locator('#workshopEpochs').fill('3');
  await train();
  assert.match(await status(), /训练完成/);
  const first = (await details()).latest_model;
  assert.ok(first.id);
  assert.equal(first.sample_count, 20);
  await page.fill('#workshopTestText', '非常开心快乐');
  await click('#evaluateWorkshopButton');
  assert.match(await output(), /预测：/);
  assert.equal(await scores.count(), 4);
  await page.selectOption('#workshopActualLabel', '开心');
  assert.equal(await scores.count(), 0);
  await click('#evaluateWorkshopButton');
  assert.match(await output(), /判断正确|实际为/);
  await page.fill('#workshopTestText', '好生气');
  assert.equal(await scores.count(), 0);
  await page.route('**/evaluate', r => r.fulfill({status: 400, json: {detail: '测试输入有误'}}), {times: 1});
  await click('#evaluateWorkshopButton');
  assert.match(await output(), /测试未完成.*测试输入有误/);
  await click('#evaluateWorkshopButton');
  assert.equal(await scores.count(), 4);

  // A rejected second run must not leave a partial curve or lose the previous model.
  await page.route(trainUrl, r => r.fulfill({status: 429, body: 'Busy'}), {times: 1});
  await train();
  assert.match(await status(), /正忙.*上次的模型/);
  await page.route(trainUrl, r => r.fulfill({contentType: 'application/x-ndjson',
    body: '{"type":"heartbeat"}\n'}), {times: 1});
  await train();
  assert.match(await status(), /训练连接已中断/);
  assert.ok(await page.isEnabled('#evaluateWorkshopButton'));
  await page.route('**/api/workshop/datasets', r => r.abort(), {times: 1});
  await train();
  assert.match(await status(), /训练完成.*刷新失败/);
  const trained = await details();
  assert.notEqual(trained.latest_model.id, first.id);
  assert.equal(trained.history.length, 2);
  await page.route('**/export?*', r => r.fulfill({status: 400, json: {detail: '导出依赖缺失'}}), {times: 1});
  const before = page.url();
  await click('#exportWorkshopButton');
  assert.equal(page.url(), before);
  assert.ok(await page.getByText('导出依赖缺失', {exact: true}).isVisible());
  await page.selectOption('#workshopExportFormat', 'json');
  const [download] = await Promise.all([page.waitForEvent('download'), click('#exportWorkshopButton')]);
  const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  assert.equal(exported.id, trained.latest_model.id);
  await click('#deployWorkshopButton');
  const link = await page.getAttribute('#workshopShare a', 'href');
  assert.equal((await page.request.get(url + link)).status(), 200);

  // Reference the same source from a second project. Editing its samples should
  // invalidate the first project's current model but preserve its training history.
  await choose('[data-kind=voice]');
  await choose('[data-kind=sentiment]');
  await page.fill('#workshopName', '共用样本');
  await page.selectOption('#workshopSourceSelect', trained.dataset.dataset_id);
  await click('#workshopUseSource');
  assert.equal(await page.innerText('#workshopSampleStatus'), '20 个样本');
  await box('开心').fill('这是新加入的一句话');
  await add('开心');
  await page.selectOption('#workshopDatasetList', id);
  await idle();
  assert.match(await status(), /数据集已有更新/);
  assert.ok(await page.isDisabled('#evaluateWorkshopButton'));
  assert.equal((await details()).history.length, 2);
  await remove(name);
  assert.equal((await page.request.get(url + link)).status(), 404);
  await choose('[data-kind=sentiment]');
  const other = await page.locator('#workshopDatasetList option').filter({hasText: '共用样本'}).getAttribute('value');
  await page.selectOption('#workshopDatasetList', other);
  await idle();
  await click('[data-page=experience]');
  const deletion = await page.request.delete(url + '/api/workshop/datasets/' + other);
  assert.ok(deletion.ok());
  await click('[data-page=workshop]');
  assert.equal(await page.inputValue('#workshopName'), '');
  assert.equal(await page.innerText('#workshopSampleStatus'), '0 个样本');
  await choose('#detectionWorkshopNav');
  await page.fill('#detProjectName', '标注工作坊回归');
  await click(button('创建项目'));
  assert.ok(await page.inputValue('#detProjectSelect'));
  await page.route('**/train', r => r.fulfill({status: 503, body: '<p>unavailable</p>'}), {times: 1});
  await click('#detTrain');
  assert.match(await page.innerText('#detTrainingStatus'), /本机服务/);
  await click('#detTrain');
  assert.match(await page.innerText('#detTrainingStatus'), /图片|样本|标注|模型/);
  await remove('标注工作坊回归');
  await choose('#detectionWorkshopNav');
  assert.equal(await page.inputValue('#detProjectName'), '');
  assert.ok(await page.isDisabled('#detTrain'));
});
