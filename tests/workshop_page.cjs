'use strict';
const assert = require('node:assert/strict');

module.exports = async function workshopPage(browser, url, test) {
  const context = await browser.newContext({viewport: {width: 1366, height: 860}, reducedMotion: 'reduce'});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack));
    const idle = () => page.waitForFunction(() => !window.Workshop.locked &&
      !window.TabularWorkshop.locked && !window.DetectionWorkshop.locked);
    const click = async selector => {
      await (typeof selector === 'string' ? page.locator(selector) : selector).click();
      await idle();
    };
    const button = name => page.getByRole('button', {name, exact: true});
    const choose = async selector => {
      await page.hover('#sidebarToggle');
      await click(selector);
      await page.mouse.move(1275, 48);
      await page.keyboard.press('Escape');
    };
    const remove = async name => {
      await choose('#workshopHistoryButton');
      const item = page.locator('.history-card').filter({has: page.getByRole('heading', {name, exact: true})});
      await click(item.locator('.history-delete-button'));
      await click(item.getByText('确认删除此项目', {exact: true}));
      assert.equal(await item.count(), 0);
    };
    await page.goto(url);
    await click('[data-page=workshop]');
    await test({page, idle, click, button, choose, remove});
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
};
