// Local service or preview. Pass --images if the image lab is also installed.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {chromium} = require('playwright');
const url = 'http://127.0.0.1:' + Number(process.argv[2] || 8010);
const images = process.argv.includes('--images');

async function check(browser, viewport) {
  const home = await browser.newPage({viewport});
  home.setDefaultTimeout(7000);
  await home.goto(url);
  await home.click('[data-page=courses]');
  const [page] = await Promise.all([home.waitForEvent('popup'), home.click('.studio-gate')]);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url());
  await page.waitForSelector('.tiles a');
  await fit();
  const links = page.locator('.tiles a');
  const ids = await links.evaluateAll(nodes => nodes.map(a => +a.hash.slice(1)));
  assert.deepEqual([...ids].sort((a, b) => a - b), Array.from({length:24}, (_, i) => i + 11));
  await page.fill('#search', 'transformer');
  assert.ok(await page.locator('.tiles a[href="#24"]').isVisible());
  await page.fill('#search','不存在的主题');
  assert.equal(await links.count(), 0);
  await page.fill('#search','');
  await page.locator('#topics button').nth(2).click();
  assert.equal(await links.count(), 5);
  await page.locator('#topics button').first().click();
  assert.equal(await links.count(), 24);
  assert.match(await page.innerText('#attention'), /57.6%/);
  await page.locator('.sentence button').last().click();
  assert.match(await page.innerText('#attention'), /7.4%/);
  await page.click('.demo a');
  await page.waitForSelector('#activity [name=verb]');
  assert.equal(await page.inputValue('#activity [name=verb]'), '整理');
  assert.match(await page.innerText('#activity'), /57.6%.*7.4%/);
  const observation = '中间词的权重下降，图书的初始向量没变。';
  await page.click('#focusLab');
  await page.click('#guideSwitch');
  assert.equal(await page.inputValue('#activity [name=verb]'), '整理');
  assert.equal(await page.locator('#adjacent').isVisible(), false);
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#explanation').isVisible());
  await page.click('#reason summary');
  await page.fill('#notes',observation);
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  assert.ok((await fs.readFile(await file.path(), 'utf8')).includes(observation));
  await page.goBack();
  await page.waitForSelector('#catalog');
  await page.goForward();
  await page.waitForSelector('#lesson');
  assert.equal(await page.inputValue('#notes'), observation);
  await page.route('**/studio-data.js', route => route.abort(), {times:1});
  await page.goto(url + '/static/studio.html#13');
  await page.getByRole('button',{name:'重新加载'}).click();
  await page.waitForSelector('#sd-main');
  assert.equal(await page.inputValue('#notes'), '');
  for (const id of ids) {
    if (!images && (id === 30 || id === 31)) continue;
    await page.click('#allLessons');
    const item = page.locator('.tiles a[href="#' + id + '"]');
    const title = await item.locator('h3').innerText();
    await item.click();
    await page.waitForFunction(t => document.getElementById('title').innerText === t &&
      document.querySelector('#activity :is(.lab-card,.pl-form)'), title);
    assert.equal(new URL(page.url()).hash, '#' + id);
    assert.ok(await page.locator('#guideText').innerText());
    const entry = ({
      11:'[data-ocr]', 12:'[data-sample]', 13:'#sd-collect', 14:'#sd-example',
      15:'#sd-example', 16:'#sd-miss', 17:'[name=b]', 18:'[name=k]', 19:'[name=iteration]',
      20:'[data-sm=shift]', 21:'[name=kernel]', 22:'[data-sm=same]', 23:'[name=verb]',
      24:'[name=mask]', 25:'[name=temperature]', 26:'[data-ocr]', 27:'[data-mode=simple]',
      28:'[data-parse]', 29:'[name=t]', 30:'.pl-actions [type=submit]', 31:'.pl-actions [type=submit]',
      32:'[data-sm=near]', 33:'#sd-vote button', 34:'#sd-example'
    })[id];
    const action = page.locator(entry).first();
    await action.waitFor();
    const box = await action.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= viewport.height, title + ': first action below fold');
    assert.ok(await page.locator('#guideText').evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 19));
    assert.ok(await page.locator('#explanation').innerText());
    if ([19,20,22,23,24,25,32].includes(id)) {
      assert.ok(await page.locator('#activity .model svg').isVisible());
      assert.ok(!(await page.locator('.model').innerHTML()).includes('NaN'));
    }
    await fit();
  }
  await page.goto(url + '/static/studio.html#999');
  await page.waitForSelector('#catalog');
  assert.deepEqual(errors, []);
  console.log('OK', viewport.width, 'overview, word change, search, history, export, retry,',
    images ? '24' : '22', 'mounted lessons');
  await home.context().close();
}

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    await check(browser,{width:1366,height:768});
    await check(browser,{width:390,height:844});
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
