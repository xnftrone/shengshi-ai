'use strict';

const assert = require('node:assert/strict');

async function textShare(page, url) {
  const api = page.request;
  async function post(path, form = {}) {
    return (await api.post(url + path, {form, failOnStatusCode: true})).json();
  }
  const root = '/api/workshop';
  const project = await post(root + '/datasets', {name: '分享回归', kind: 'sentiment'});
  const path = root + '/datasets/' + project.id;
  for (const [label, text] of [['晴天', '太阳很明亮'], ['雨天', '下雨要带伞']]) {
    await post(path + '/samples', {label, text});
  }
  const model = await post(path + '/train', {epochs: '8', validation_split: '0'});
  const share = await post(root + '/models/' + model.id + '/deploy');
  await page.goto(url + share.path);
  const text = page.locator('#sample'), submit = page.locator('#submit'), result = page.locator('#result');
  await text.fill('太阳很明亮');
  await submit.click();
  await result.filter({hasText: /预测：晴天/}).waitFor();
  await text.fill('下雨要带伞');
  assert.doesNotMatch(await result.innerText(), /预测：晴天/);
  await page.route('**/share/*/evaluate', route => route.fulfill({
    status: 503, contentType: 'text/html', body: '<p>offline</p>'
  }), {times: 1});
  await submit.click();
  await result.filter({hasText: /本机服务/}).waitFor();
  await submit.click();
  await result.filter({hasText: /预测：雨天/}).waitFor();
  const detail = await (await api.get(url + path)).json();
  assert.equal(detail.classes.flatMap(group => group.samples).length, 2);
  await api.delete(url + path, {failOnStatusCode: true});
  await submit.click();
  await result.filter({hasText: /失效/}).waitFor();
  const invalid = await page.reload();
  assert.equal(invalid.status(), 404);
  await result.filter({hasText: /失效/}).waitFor();
  assert.ok(await submit.isDisabled());
}

async function audioShare(page, url) {
  // Use the real share form with synthetic audio. No microphone permission needed.
  const token = '1234567890';
  await page.route('**/share/' + token, async route => {
    if (route.request().isNavigationRequest()) {
      return route.fulfill({response: await page.request.get(url + '/static/workshop-share.html')});
    }
    await route.fulfill({json: {kind: 'voice', labels: ['甲', '乙']}});
  });
  const sent = [];
  await page.route('**/share/' + token + '/evaluate', async route => {
    sent.push(route.request().postDataBuffer().toString().includes('recorded') ? 'recorded' : 'file');
    await route.fulfill({json: {label: '甲', score_type: 'softmax', confidence: 0.875}});
  });
  await page.goto(url + '/share/' + token);
  const file = page.locator('#sample'), submit = page.locator('#submit');
  const record = page.locator('#input button'), result = page.locator('#result');
  await page.evaluate(() => {
    window.WorkshopAudio.open = async () => ({
      record: async () => new Blob(['recorded']), close() {}
    });
    window.WorkshopAudio.convert = async file => file;
  });
  const upload = {name: 'sample.wav', mimeType: 'audio/wav', buffer: Buffer.from('uploaded')};
  await file.setInputFiles(upload);
  await record.click();
  await result.filter({hasText: /录音完成/}).waitFor();
  await submit.click();
  await result.filter({hasText: /预测：甲/}).waitFor();
  assert.deepEqual(sent, ['recorded']);
  await file.setInputFiles(upload);
  await submit.click();
  await result.filter({hasText: /预测：甲/}).waitFor();
  assert.deepEqual(sent, ['recorded', 'file']);
  await record.click();
  await result.filter({hasText: /录音完成/}).waitFor();
  await page.evaluate(() => {
    window.WorkshopAudio.open = async () => {throw Error('录音失败');};
  });
  await record.click();
  await result.filter({hasText: /录音失败/}).waitFor();
  await submit.click();
  await result.filter({hasText: /请先上传或录制/}).waitFor();
  assert.equal(sent.length, 2);
  // The permission prompt can resolve after the user has left this tab.
  await page.evaluate(() => {
    window.WorkshopAudio.open = () => new Promise(resolve => {
      window.grantAudio = () => resolve({
        record() { throw Error('不能开始录音'); },
        close() { window.released = true; }
      });
    });
  });
  await record.click();
  assert.ok(await file.isDisabled());
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    window.grantAudio();
  });
  await result.filter({hasText: /录音已停止/}).waitFor();
  assert.ok(await page.evaluate(() => window.released));
  assert.ok(await file.isEnabled());
}

async function tableShare(page, url) {
  const a = 'a'.repeat(32), b = 'b'.repeat(32);
  await page.route('**/api/tabular/share/*', route => {
    const name = route.request().url().endsWith(a) ? '甲' : '乙';
    if (route.request().method() === 'POST') {
      return route.fulfill({json: {results: [{value: '来自' + name}], warnings: []}});
    }
    return route.fulfill({json: {name, target: '用电量', task: 'regression', fields: [{name: '天数', type: 'number'}]}});
  });
  const path = url + '/static/tabular-share.html#';
  await page.goto(path + a);
  await page.locator('#title').filter({hasText: '甲'}).waitFor();
  await page.goto(path + b);
  await page.locator('#title').filter({hasText: '乙'}).waitFor();
  await page.fill('#fields input', '7');
  await page.click('#predict');
  await page.locator('#result').filter({hasText: '来自乙'}).waitFor();
  await page.route('**/api/tabular/share/*', route => route.abort(), {times: 1});
  await page.click('#predict');
  await page.locator('#result').filter({hasText: '本机服务'}).waitFor();
  assert.ok(await page.isEnabled('#predict'));
}

module.exports = async function(browser, url) {
  const page = await browser.newPage({viewport: {width: 390, height: 844}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(6000);
  try {
    await textShare(page, url);
    await audioShare(page, url);
    await tableShare(page, url);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};
