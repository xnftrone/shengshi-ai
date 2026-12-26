// Start the local site, then run with Chrome and Playwright.
// NODE_PATH=.local/node_modules node tests/prompt_lab.cjs [port] [--live] [--courses]
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {chromium} = require('playwright');
const base = 'http://127.0.0.1:' + Number(process.argv[2] || 8001);
const live = process.argv.includes('--live');
const courses = process.argv.includes('--courses');
const wait = live ? 305000 : 8000;

async function download(page, locator) {
  const [file] = await Promise.all([page.waitForEvent('download'), locator.click()]);
  return fs.readFile(await file.path());
}

async function check(browser, width, height, mode) {
  const page = await browser.newPage({viewport:{width,height}});
  const errors = [];
  const requests = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  if (!live) {
    // Simulated protocol responses only. No fixture ever enters the site code.
    await page.route('**/api/image-lab/status', route =>
      route.fulfill({json:{configured:false,detail:'测试环境未配置模型'}}));
  }
  await page.route('**/api/image-lab/generate', async route => {
    const data = route.request().postDataJSON();
    requests.push(data);
    if (requests.length === 1) return route.fulfill({status:429,json:{detail:'测试占用，请重试'}});
    if (live) return route.continue();
    if (requests.length === 4) return route.fulfill({status:503,json:{detail:'测试故障'}});
    await new Promise(resolve => setTimeout(resolve, 200));
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL());
    return route.fulfill({json:{...data,model:'synthetic',image:png,device:'test',
      scheduler:'test',steps:18,guidance:7.5,sha256:String(requests.length),seconds:1,width:300,height:150}});
  });
  await page.goto(base + '/static/' + (mode ? 'studio.html#' + mode : 'paint.html'));
  const lab = page.locator('.pl-lab');
  const submit = lab.locator('[type=submit]');
  const prompt = lab.locator('[name=prompt]');
  const seed = lab.locator('[name=seed]');
  const status = lab.locator('.pl-message');
  const gallery = lab.locator('figure');
  await lab.waitFor();
  const initial = await prompt.inputValue();
  await submit.click();
  await status.filter({hasText:'测试占用'}).waitFor();
  assert.equal(await prompt.inputValue(), initial);
  assert.equal(await gallery.count(), 0);
  async function submitAndCheck(n) {
    await submit.click();
    assert.ok(await submit.isDisabled());
    assert.equal(await gallery.count(), n - 1);
    await page.waitForFunction(() => !document.querySelector('.pl-form [type=submit]').disabled, null, {timeout:wait});
    assert.equal(await gallery.count(), n, await status.innerText());
    assert.ok(await gallery.last().locator('img').evaluate(img => img.naturalWidth > 0));
  }
  await submitAndCheck(1);
  assert.deepEqual(requests[0], requests[1]);
  if (mode === 31) {
    assert.ok(await prompt.evaluate(el => el.readOnly));
    assert.equal(await seed.inputValue(), '43');
    await seed.fill('42');
    await submit.click();
    assert.equal(requests.length, 2);
    await seed.fill('43');
  } else {
    if (mode === 30) {
      await submit.click();
      assert.equal(requests.length, 2);
    }
    await lab.getByText('蓝色茶壶', {exact:true}).click();
  }
  await submitAndCheck(2);
  if (mode) {
    const split = lab.locator('.pl-swipe input');
    await split.fill('75');
    assert.equal(await lab.locator('.pl-overlay').evaluate(el => el.style.getPropertyValue('--split')), '75%');
  }
  assert.equal(requests[1].seed === requests[2].seed, mode !== 31);
  assert.equal(requests[1].prompt === requests[2].prompt, mode === 31);
  const png = await download(page, gallery.first().locator('button'));
  assert.equal(png.subarray(1,4).toString(), 'PNG');
  await lab.locator('.pl-check textarea').fill('观察两张图。');
  const record = JSON.parse((await download(page, lab.locator('.pl-check button'))).toString());
  assert.equal(record.observation,'观察两张图。');
  assert.equal(record.images.length, 2);
  for (const [i, info] of record.images.entries()) {
    assert.equal(info.prompt, requests[i + 1].prompt);
    assert.equal(info.seed, requests[i + 1].seed);
    assert.ok(!('image' in info));
  }
  if (live) {
    assert.notEqual(record.images[0].sha256, record.images[1].sha256);
    assert.match(record.images[0].model, /^nota-ai\/bk-sdm-/);
  } else {
    await submit.click();
    await status.filter({hasText:'测试故障'}).waitFor();
    assert.equal(await gallery.count(), 2);
    assert.equal(await prompt.inputValue(), requests[2].prompt);
    assert.ok(await submit.isEnabled());
    page.once('dialog', d => d.accept());
    await lab.locator('.pl-reset').click();
    assert.equal(await gallery.count(), 0);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log('OK', width, mode || 'free', live ? 'real images' : 'simulated transport', 'retry, separate results and downloads');
  await page.close();
}

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    await check(browser,1366,768,0);
    if (!live) await check(browser,390,844,0);
    if (courses) {
      await check(browser,1366,768,30);
      await check(browser,767,886,31);
    }
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
