'use strict';
const assert = require('node:assert/strict');

module.exports = async function runtime(browser, site) {
  const page = await browser.newPage();
  try {
    await page.goto(site);
    const context = page.context();
    const external = [];
    context.on('request', request => {
      const url = new URL(request.url());
      if (url.protocol.startsWith('http') && url.origin !== site) external.push(url.href);
    });
    // Fail a transitive dependency exactly once. The next run must build a
    // fresh worker on the same page, without ever advertising a broken kernel.
    let missing = 'pytz';
    await context.route('**/*.whl', route => missing && route.request().url().includes('/' + missing + '-')
      ? route.fulfill({status: 404, body: 'missing'}) : route.continue());
    await page.evaluate(() => {
      const events = [];
      const python = new window.CoursePython(event => events.push(event), {packages: ['pandas']});
      window.runExample = async code => {
        events.length = 0;
        try {
          await python.run(code);
        } catch (error) {
          if (!events.some(e => e.type === 'error')) throw error;
        }
        const stream = name => events.filter(e => e.name === name).map(e => e.text).join('');
        return {stdout: stream('stdout'), stderr: stream('stderr'), ready: python.ready,
          error: events.find(e => e.type === 'error')?.message};
      };
      window.lessonPython = python;
    });
    const run = code => page.evaluate(source => window.runExample(source), code);
    const notReady = await run('print("not ready")');
    assert.equal(notReady.ready, false);
    assert.equal(notReady.stdout, '');
    assert.match(notReady.error, /matplotlib.*重试/);
    missing = 'pandas';
    const incomplete = await run('print("not ready")');
    assert.equal(incomplete.ready, false);
    assert.match(incomplete.error, /pandas.*重试/);
    missing = null;
    const retry = await run("import pandas as pd\nn = 41\nprint(pd.__version__, end='')");
    assert.equal(retry.ready, true);
    assert.equal(retry.stdout, '2.2.3');
    const warning = await run("import sys\nprint('提示', file=sys.stderr, end='')");
    assert.equal(warning.stderr, '提示');
    const failure = await run("print('保留', end='')\nraise ValueError('重试')");
    assert.equal(failure.stdout, '保留');
    assert.equal(failure.stderr, '');
    assert.match(failure.error, /ValueError: 重试/);
    const next = await run('n + 1');
    assert.equal(next.stdout, '42\n');
    assert.equal(next.stderr, '');
    const long = await run("print('a' * 160010)");
    assert.equal(long.stdout.length, 160000);
    assert.match(long.stderr, /截断/);
    const interrupted = await page.evaluate(async () => {
      const python = window.lessonPython;
      const current = python.run('import asyncio\nawait asyncio.sleep(10)').catch(error => error.message);
      const competing = await python.run('print(n)').catch(error => error.message);
      python.stop();
      return [await current, competing, python.ready];
    });
    assert.match(interrupted[0], /停止/);
    assert.match(interrupted[1], /还在运行/);
    assert.equal(interrupted[2], false);
    assert.equal((await run("print('n' in globals())")).stdout, 'False\n');
    assert.deepEqual(external, []);
    console.log('Python runtime OK: local packages, retry, stream isolation, output limit and restart');
  } finally {
    await page.close();
  }
};
