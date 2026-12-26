// Optional Chrome check. Start scripts/preview.py --port 18611, then run
// NODE_PATH=.local/node_modules node tests/studio_data.cjs 18611
'use strict';
const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {chromium} = require('playwright');
const url = 'http://127.0.0.1:' + Number(process.argv[2] || 18611) + '/static/studio.html#';

async function check(browser, viewport) {
  const page = await browser.newPage({viewport});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const images = () => page.locator('.sd-set img').evaluateAll(nodes => nodes.map(node => node.src));
  const text = selector => page.innerText(selector);
  const click = id => page.click('#sd-' + id);
  const fit = async () => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow on ' + page.url());

  await page.goto(url + 13);
  await page.check('#sd-manual');
  await click('collect');
  assert.equal(await page.locator('#sd-draft select option:checked[value=""]').count(), 12);
  await page.uncheck('#sd-manual');
  await click('collect');
  const t = await images();
  assert.equal(t.length, 12);
  await click('check');
  assert.match(await text('#sd-feedback'), /T03.*T07/);
  assert.ok(await page.isDisabled('#sd-save'));
  await page.selectOption('[data-index="2"]', '1');
  await page.selectOption('[data-index="6"]', '1');
  await page.selectOption('[data-index="1"]', '-1');
  await click('check');
  await fit();
  await click('save');
  await page.reload();
  assert.match(await text('#sd-main'), /竖纹 6 张.*横纹 5 张.*剔除 1 张/);
  assert.deepEqual(await images(), t);
  const [album] = await Promise.all([page.waitForEvent('download'), click('album')]);
  const sheet = await readFile(await album.path(), 'utf8');
  assert.equal(sheet.match(/data:image\/png/g).length, 18);
  assert.ok(sheet.includes(t[1]));
  assert.match(sheet, /T02[\s\S]*已剔除[\s\S]*V06/);

  await page.click('#sd-main a[href="#14"]');
  await click('train');
  await page.click('.lab-result summary');
  assert.match(await text('.lab-result'), /答对 11 \/ 11[\s\S]*损失 0.693 → 0.[01]/);
  await click('predict');
  assert.match(await text('#sd-answer'), /误判/);
  await page.click('#sd-experiment summary');
  await page.fill('#sd-plan', '只改特征，再试蓝色横纹');
  await click('remember');
  await page.reload();
  assert.equal(await page.inputValue('#sd-plan'), '只改特征，再试蓝色横纹');
  await page.selectOption('#sd-mode', 'edge');
  await click('train');
  await click('predict');
  assert.match(await text('#sd-answer'), /正确/);
  await fit();

  await page.click('#sd-main a[href="#15"]');
  await click('compare');
  assert.match(await text('#sd-trial'), /方向.*答对 6 \/ 6[\s\S]*颜色.*答对 3 \/ 6/);
  assert.equal((await images()).length, 12);
  await page.selectOption('#sd-choice', 'S17-M2');
  await page.fill('#sd-reason', '方向模型在 V 答对 6 张');
  await page.click('#sd-choose button');
  await page.reload();
  assert.match(await text('#sd-decision'), /已锁定 S17-M2[\s\S]*在 E 答对 6\/6/);
  assert.equal(await page.locator('#sd-choice').count(), 0);
  const ve = await images();
  assert.deepEqual(ve.slice(0,6), ve.slice(6,12));
  await fit();

  await page.click('#sd-main a[href="#34"]');
  assert.equal(await page.inputValue('#sd-model'), 'S17-M2');
  await click('open-work');
  assert.match(await text('#sd-work'), /S17-M2.*方向.*答对 6 \/ 6/);
  assert.equal(new Set([...t, ...ve, ...await images()]).size, 30);
  await page.fill('#sd-use', 'W01 判断正确');
  await page.fill('#sd-limit', '未测 <45°> 与复合条纹');
  const [file] = await Promise.all([
    page.waitForEvent('download'), page.click('#sd-share button')
  ]);
  const html = await readFile(await file.path(), 'utf8');
  assert.equal(html.match(/data:image\/png/g).length, 6);
  assert.match(html, /T02[\s\S]*S17-M2[\s\S]*复查方法[\s\S]*未测 &lt;45°&gt;/);
  await page.reload();
  assert.equal(await page.inputValue('#sd-limit'), '未测 <45°> 与复合条纹');
  await fit();

  await page.goto(url + 16);
  const counts = () => page.locator('#sd-results td').allTextContents();
  await page.click('#sd-results summary');
  assert.match(await text('#sd-results'), /准确率相同。B 扣分较少/);
  assert.deepEqual((await counts()).slice(1,6), ['8','2','4','86','94%']);
  await page.fill('#sd-miss', '4');
  assert.match(await text('#sd-results'), /A 扣分较少/);
  await page.selectOption('#sd-a','1');
  assert.match(await text('#sd-results'), /无分母/);
  assert.equal(await page.locator('#sd-raw tbody tr').count(), 100);
  await fit();

  await page.goto(url + 33);
  await page.click('#sd-vote button:first-child');
  assert.match(await text('#sd-balanced'), /136[\s\S]*133[\s\S]*B 扣分更少/);
  await page.fill('#sd-fee', '29');
  assert.match(await text('#sd-balanced'), /137[\s\S]*A 扣分更少/);
  await page.fill('#sd-light', '0');
  assert.match(await text('#sd-balanced table'), /120\/400[\s\S]*160\/400/);
  assert.match(await text('#sd-balanced .lab-result'), /B 扣分更少/);
  await fit();
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Studio data checks passed at', viewport);
}

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    await check(browser, {width:1366, height:768});
    await check(browser, {width:390, height:844});
    for (const id of [14, 15, 34]) {
      const page = await browser.newPage();
      await page.goto(url + id);
      await page.click('#sd-example', {timeout:5000});
      await page.waitForSelector(({14:'#sd-train', 15:'#sd-compare', 34:'#sd-open-work'})[id], {timeout:5000});
      await page.close();
    }
    console.log('Studio data examples passed');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
