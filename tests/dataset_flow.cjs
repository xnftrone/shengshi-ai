'use strict';

const assert = require('node:assert/strict');

module.exports = async function check(browser, url) {
  const page = await browser.newPage({viewport: {width: 1366, height: 768}, reducedMotion: 'reduce'});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = name => page.getByRole('button', {name, exact: true});
  const idle = () => page.waitForFunction(() => !window.DatasetLibrary.locked && !window.DetectionAnnotator.locked);
  async function create(kind) {
    await button('创建数据集').click();
    await page.fill('#datasetDialogName', '合成素材 ' + kind);
    await page.selectOption('#datasetDialogKind', kind);
    await button('创建').click();
    await idle();
  }
  async function remove() {
    await button('删除数据集').click();
    await button('确认').click();
    await idle();
    await page.locator('#datasetLibraryHome').waitFor();
  }

  try {
    await page.route('**/api/datasets', route =>
      route.fulfill({status: 503, contentType: 'text/html', body: '<p>Unavailable</p>'}), {times: 1});
    await page.goto(url);
    await page.click('[data-page=datasets]');
    await idle();
    const status = page.locator('#datasetStatus');
    assert.match(await status.innerText(), /本机服务/);
    await page.click('#refreshDatasetLibrary');
    await idle();
    assert.equal(await status.evaluate(n => n.classList.contains('ds-error')), false);

    await create('sentiment');
    const drafts = page.locator('.ds-class textarea');
    const long = '字'.repeat(20001);
    await drafts.first().fill('已保存\n' + long + '\n还未提交');
    await drafts.last().fill('第二类的草稿');
    await button('添加文本').first().click();
    await idle();
    assert.match(await status.innerText(), /1\/3.*文本框/);
    assert.equal(await drafts.first().inputValue(), long + '\n还未提交');
    assert.equal(await drafts.last().inputValue(), '第二类的草稿');
    await drafts.first().fill('更正\n还未提交');
    await button('添加文本').first().click();
    await idle();
    assert.equal(await drafts.first().inputValue(), '');
    assert.equal(await drafts.last().inputValue(), '第二类的草稿');
    await page.locator('.ds-class input[type=file]').last().setInputFiles({
      name: '短句.txt', mimeType: 'text/plain', buffer: Buffer.from('你好\r\n\r\n再见')
    });
    await idle();
    assert.equal(await drafts.last().inputValue(), '第二类的草稿');
    const rename = page.getByLabel('类别名称：类别2', {exact: true});
    await rename.fill('问候');
    await rename.press('Tab');
    await idle();
    assert.equal(await page.getByLabel('问候 的文本样本').inputValue(), '第二类的草稿');
    assert.deepEqual((await page.locator('.ds-sample p').allTextContents()).sort(),
      ['已保存', '更正', '还未提交', '你好', '再见'].sort());
    await remove();

    // Selection is not a change to a reviewed annotation, even after an autosave.
    await create('detection');
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 160;
      return canvas.toDataURL().split(',')[1];
    });
    await page.locator('.det-toolbar input').setInputFiles({
      name: '素材.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64')
    });
    await idle();
    const summary = page.locator('.ds-detail-head p');
    assert.match(await summary.innerText(), /v3 · 1 个样本/);
    const board = page.locator('.det-board svg');
    await board.scrollIntoViewIfNeeded();
    const {x, y, width, height} = await board.boundingBox();
    await page.mouse.move(x + width * 0.4, y + height * 0.4);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.6, y + height * 0.6);
    await page.mouse.up();
    await button('确认标注完成').click();
    await idle();
    const reviewed = await summary.innerText();
    assert.match(reviewed, /1 个样本/);
    assert.doesNotMatch(reviewed, /v3 /);
    await button('选择 / 移动').click();
    await board.locator('rect').first().click();
    await idle();
    assert.match(await page.innerText('.det-annotation-state'), /已标注 · 1 个框/);
    assert.equal(await summary.innerText(), reviewed);
    await page.keyboard.press('Delete');
    await idle();
    assert.match(await page.innerText('.det-annotation-state'), /未标注 · 0 个框/);
    await page.keyboard.press('Control+z');
    await idle();
    await button('重新载入标注').click();
    await idle();
    assert.match(await page.innerText('.det-annotation-state'), /已标注 · 1 个框/);
    await remove();
    await page.setViewportSize({width: 390, height: 844});
    await create('image');
    const picker = page.locator('.ds-class input[type=file]').first();
    const valid = {name: '素材.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64')};
    const bad = {...valid, name: '坏图片.png', buffer: Buffer.from('bad')};
    await picker.setInputFiles([valid, bad]);
    await idle();
    assert.match(await status.innerText(), /1\/2.*坏图片\.png/);
    assert.equal(await page.locator('.ds-sample img').count(), 1);
    await picker.setInputFiles(valid);
    await idle();
    assert.equal(await page.locator('.ds-sample img').count(), 2);
    await button('移除类别1样本').first().click();
    await idle();
    assert.equal(await page.locator('.ds-sample img').count(), 1);
    await remove();

    await create('voice');
    // Mono PCM, 16 kHz, 0.25 seconds. No microphone or audio assets required.
    const sound = Buffer.alloc(44 + 8000);
    sound.write('RIFF');
    sound.writeUInt32LE(sound.length - 8, 4);
    sound.write('WAVEfmt ', 8);
    sound.writeUInt32LE(16, 16);
    sound.writeUInt16LE(1, 20);
    sound.writeUInt16LE(1, 22);
    sound.writeUInt32LE(16000, 24);
    sound.writeUInt32LE(32000, 28);
    sound.writeUInt16LE(2, 32);
    sound.writeUInt16LE(16, 34);
    sound.write('data', 36);
    sound.writeUInt32LE(8000, 40);
    for (let i = 0; i < 4000; i++) sound.writeInt16LE(12000 * Math.sin(i * 0.24), 44 + i * 2);
    await picker.setInputFiles({name: '声音.wav', mimeType: 'audio/wav', buffer: sound});
    await idle();
    assert.equal(await page.locator('.ds-sample audio').count(), 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await remove();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};
