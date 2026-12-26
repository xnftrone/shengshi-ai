// Optional interaction checks. Start scripts/preview.py and use Playwright with Chrome:
// node tests/studio_math.cjs [port]
'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function exercise(browser) {
  const page = await browser.newPage({viewport: {width: 1366, height: 768}});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const url = 'http://127.0.0.1:' + Number(process.argv[2] || 8010) + '/static/studio.html#';
  const activity = page.locator('#activity');
  const live = activity.locator('.sm-live');
  const text = async () => (await live.textContent()).replace(/\s+/g, ' ');
  const action = name => activity.locator(`[data-sm="${name}"]`);
  const control = name => activity.locator(`[name="${name}"]`);
  const rows = () => live.locator('tbody tr').evaluateAll(items =>
    items.map(row => [...row.cells].map(cell => cell.textContent.trim())));
  const open = async id => {
    await page.goto(url + id);
    await page.waitForFunction(id => document.querySelector(`#groups [href="#${id}"] h3`).textContent ===
      document.querySelector('#title').textContent, id);
    await live.waitFor();
  };

  await open(17);
  assert.match(await text(), /13 米/);
  await control('b').fill('3');
  assert.deepEqual((await rows())[2], ['3', '8', '9', '1']);
  assert.match(await text(), /4.4 → 0.4 m²/);
  await control('w').fill('3');
  assert.match(await text(), /21 米/);

  await open(18);
  assert.deepEqual((await rows()).map(row => row[0]), ['T01', 'T02', 'T03']);
  assert.match(await text(), /甲 1 票，乙 2 票 → 乙/);
  await control('k').selectOption('1');
  assert.match(await text(), /甲 1 票，乙 0 票 → 甲/);
  await control('x').fill('8');
  await control('y').fill('4.5');
  assert.equal((await rows())[0][2], '0');

  await open(19);
  await control('rate').selectOption('0.5');
  await control('iteration').fill('6');
  assert.match(await text(), /已经到达最低点/);
  await control('rate').selectOption('0.05');
  await page.click('.sm-guess summary');
  await action('check').click();
  assert.match(await text(), /先输入/);
  await control('guess').fill('1.2');
  await action('check').click();
  assert.match(await text(), /预测正确/);
  assert.deepEqual((await rows())[1], ['1', '1.2', '3.64']);
  await control('rate').selectOption('1.1');
  assert.doesNotMatch(await text(), /预测正确/);
  await action('check').click();
  assert.ok(Number((await rows())[6][2]) > 4.4);

  await open(20);
  assert.match(await text(), /→ 50% · 浇水/);
  await action('shift').click();
  assert.match(await text(), /→ 43.78% · 暂不浇水/);
  await control('x1').fill('8');
  assert.equal((await rows())[0][3], '4');

  await open(21);
  assert.match(await text(), /九项相加得 6/);
  await action('pixel-3,3').click();
  assert.match(await text(), /九项相加得 4/);
  await action('reset').click();
  assert.match(await text(), /九项相加得 6/);
  await control('kernel').selectOption('horizontal');
  assert.match(await text(), /九项相加得 0/);
  await control('image').selectOption('horizontal');
  assert.match(await text(), /九项相加得 6/);
  await control('stride').selectOption('2');
  assert.equal(await activity.locator('.sm-matrix button[aria-pressed]').count(), 9);
  await action('1,1').click();
  assert.match(await text(), /第 2 行，第 2 列/);
  assert.equal(await activity.locator('.sm-focus').count(), 9);

  await open(22);
  assert.match(await text(), /0.9354/);
  await control('b').fill(await control('a').inputValue());
  assert.equal(await live.locator('b').first().textContent(), '1');
  await control('b').fill('！');
  assert.match(await text(), /零向量/);
  await action('same').click();
  assert.ok(Number(await live.locator('b').first().textContent()) < 0.9);

  await open(23);
  assert.deepEqual((await rows()).slice(0, 3).map(row => row[3]), ['28.4%', '57.6%', '14%']);
  assert.match(await text(), /「图书」的输出 \(1.218, 0.716\)/);
  const diagram = () => live.locator('.model svg').textContent();
  assert.match(await diagram(), /57.6%/);
  await control('verb').selectOption('整理');
  assert.match(await diagram(), /7.4%/);
  assert.match(await text(), /「图书」的输出 \(0.736, 0.38\)/);
  assert.match(await text(), /查表向量 \(0, 1\) → \(0, 1\)/);
  assert.match(await text(), /点积 3 → -1，权重 57.6% → 7.4%/);
  await control('query').selectOption('1');
  assert.match(await text(), /查表向量 \(1, 1\) → \(-1, 1\)/);

  await open(24);
  assert.match(await diagram(), /被遮住/);
  const layer = await rows();
  assert.equal(layer[1][2], '(0.33, 0.67, 0)');
  assert.notEqual(layer[1][1], layer[1][2]);
  // For the middle word, unmasked dot products are 3, 4, 1.
  // Masking the last leaves [1/(1+exp(1/√2)), 1−that, 0].
  assert.equal(layer.at(-1)[2], '(1.212, 0.025, -1.237)');
  await control('mask').selectOption('0');
  assert.ok((await rows()).every(row => row[1] === row[2]));
  await control('mask').selectOption('1');
  await control('position').selectOption('2');
  assert.doesNotMatch(await diagram(), /被遮住/);
  assert.ok((await rows()).every(row => row[1] === row[2]));

  await open(25);
  assert.match(await text(), /本次抽到 读书会/);
  assert.equal((await rows())[2][2], '45.62%');
  await control('temperature').selectOption('0.5');
  assert.equal((await rows())[2][2], '86.65%');
  assert.notEqual((await rows())[1][2], '0%');
  assert.match(await text(), /本次抽到 运动会/);
  await control('temperature').selectOption('2');
  await control('seed').fill('17');
  assert.match(await text(), /本次抽到 运动会/);

  await open(29);
  assert.match(await text(), /≈ -0.85/);
  await control('t').fill('0');
  assert.match(await text(), /≈ -1.798/);
  await control('t').fill('12');
  await action('train').click();
  await action('train').click();
  assert.equal(await action('train').textContent(), '继续训练');
  await action('train').click();
  await activity.locator('[data-sm="train"]:disabled').waitFor();
  assert.match(await text(), /1.069022 → 0.330171/);
  assert.deepEqual((await rows())[0].slice(-2), ['27', '37']);
  await control('t').fill('12');
  await control('seed').selectOption('23');
  assert.deepEqual((await rows())[0].slice(-2), ['31', '33']);
  const point = (await rows())[0][1];
  await control('t').fill('24');
  assert.notEqual((await rows())[0][1], point);

  await open(32);
  await action('near').click();
  assert.match(await text(), /改奖励 → 走到前厅/);
  await control('reward').fill('2');
  assert.match(await text(), /改奖励 → 就近转交/);
  assert.equal((await rows())[0][3], '1');
  await action('hall').click();
  assert.equal((await rows())[1][3], '1.25');
  await action('counter').click();
  assert.equal((await rows())[2][3], '4');

  await page.setViewportSize({width: 375, height: 812});
  for (const id of [17, 18, 19, 20, 21, 22, 23, 24, 25, 29, 32]) {
    await open(id);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Unexpected horizontal overflow in lesson ' + id);
    if (id === 29) await action('train').click(); // Leaving must abort further training frames.
  }
  await action('hall').click();
  assert.equal((await rows())[1][3], '1.25');
  assert.deepEqual(errors, []);
  console.log('OK: 11 numerical lessons, desktop interactions and mobile layout');
}

(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  try { await exercise(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
