'use strict';

const assert = require('node:assert/strict');

const labs = {18: 'rlev18', 19: 'rltf19', 20: 'rlpj20'};

module.exports = function verify(results) {
  // These setup cells only declare data or functions. Their consumers run below.
  const silent = new Set([
    '2.run', '4.data', '4.run', '5.evaluate', '6.sweep', '7.data', '7.evaluate',
    '8.data', '8.returns', '9.data', '9.step', '10.data', '10.step', '11.data',
    '11.choose', '12.data'
  ]);
  const outputs = new Map();
  for (const {file, number, id, stdout, stderr, images} of results) {
    const key = number + '.' + id;
    const label = file + ':' + id;
    assert.equal(stderr.trim(), '', label);
    assert.equal(images, 0, label);
    assert.equal(Boolean(stdout.trim()), !silent.has(key), label);
    outputs.set(key, stdout);
  }
  assert.equal(outputs.size, 60);
  assert.match(outputs.get('1.learn'), /下一次选择： 平路/);
  assert.match(outputs.get('1.change'), /按本课规则选择： 短路/);
  assert.match(outputs.get('2.compare'), /先取书 步数： 5 .*成功终止： True 上限截断： False/);
  assert.match(outputs.get('3.reverse'), /两种算法一致，G0= 3\.67/);
  const explore = require('../static/rl-explore-core');
  assert.deepEqual(Array.from(outputs.get('4.compare').matchAll(/累计奖励： (\d+)/g),
    m => Number(m[1])), explore.epsilons.map(epsilon => explore.run(epsilon).total));
  assert.match(outputs.get('5.compare'), /路口V： 3\.15.*路口V： 1\.35/s);
  assert.match(outputs.get('6.compare'), /实际迭代出发点： 2\.635/);
  assert.deepEqual(Array.from(outputs.get('7.iterate').matchAll(/价值： \{'出发点': ([\d.]+)/g),
    m => Number(m[1])), [1.6, 1.6, 3.67]);
  assert.match(outputs.get('8.estimate'), /完整经历 3 均值： \{'出发点': 1\.9, '路口': 2\.3333, '前厅': 3\.0/);
  assert.match(outputs.get('9.compare'), /完整记录 1 TD： \{'出发点': -0\.1, '路口': -0\.1, '前厅': 2\.5/);
  for (const [number, method] of [[10, 'qlearning'], [11, 'sarsa']]) {
    const {q} = require('../static/rl-' + method + '-core').run();
    const output = outputs.get(number + '.train');
    const value = output.match(/'走到前厅': ([\d.]+)/);
    assert.equal(Number(value?.[1]), Number(q.corner.hall.toFixed(6)), method);
    assert.match(output, /关闭探索后的路线： \['走到前厅', '柜台送达'\]/);
  }
  assert.match(outputs.get('12.compare'), /期限失败核对： \(False, 6, 6, 6\.0, 4\.68559\)/);
  assert.match(outputs.get('13.update'), /新参数 1\.05 1\.1/);
  assert.match(outputs.get('14.update'), /转角 .*新Q .*1\.7575/);
  assert.match(outputs.get('15.update'), /新在线参数 .*0\.5225.*目标保持原值/s);
  assert.match(outputs.get('16.update'), /更新后概率 .*0\.513996/);
  assert.match(outputs.get('17.update'), /新概率 \[0\.49375, 0\.50625\]/);

  // Check the actual validation runs, including failed tasks and all traffic plans.
  assert.match(outputs.get('18.data'), /训练种子 1801\s+验证种子 180101 条数 100/);
  assert.match(outputs.get('18.sample'), /平均回报 3\.562 低回报比例 0\.09/);
  assert.match(outputs.get('18.update'), /均值的平均 3\.051333.*均值的平均 4\.233333/s);
  assert.match(outputs.get('19.sample'), /旧Q 0 奖励 -7 下一合法最大Q 0 目标 -7/);
  assert.match(outputs.get('19.sample'), /计算的新Q -1\.05 网页实际新Q -1\.05/);
  const traffic = outputs.get('19.update');
  const plans = require('../static/rl-traffic-core').schedule('validation');
  const rows = traffic.trim().split('\n').filter(line => !line.startsWith('车流 '));
  const policies = ['fixed', 'queue', 'q60', 'q180'];
  assert.equal(rows.length, plans.length * policies.length);
  for (const {seed} of plans) {
    assert.deepEqual(rows.filter(row => row.startsWith(seed + ' ')).map(row => row.split(' ')[1]), policies);
  }
  assert.match(outputs.get('20.data'), /验证记录数： 18/);
  assert.match(outputs.get('20.sample'), /目标\/计算的新Q\/网页新Q： -1 -0\.3 -0\.3/);
  assert.match(outputs.get('20.update'), /200次 成功率 0\.333 平均行动 2\.167 平均回报 -5\.5/);
  assert.match(outputs.get('20.update'), /600次 成功率 1\.0 平均行动 4\.167 平均回报 5\.833/);
};

module.exports.prepare = async (page, number, cell) => {
  const prefix = labs[number];
  if (!prefix || cell.id !== 'data') return;
  // An empty classroom must not silently substitute example results.
  await page.locator('#' + prefix + 'Cell-data button[data-cell="data"]').click();
  assert.match(await page.innerText('#' + prefix + 'RunNotice-data'), /先.*训练.*验证/);
  assert.match(await page.innerText('#' + prefix + 'CellState-data'), /尚未运行/);

  const visual = key => page.locator('[data-' + prefix + '-visual="' + key + '"]');
  const timeout = 60_000;
  if (number === 18) {
    await visual('first').click();
    await visual('next').click({timeout});
    await visual('next').click({timeout});
    await page.locator('[data-rlev18-visual="choose20"]:enabled').waitFor({timeout});
  } else {
    await visual('train').click();
    await visual('compare').click({timeout});
    await page.locator('#' + prefix + 'SelectPolicy:enabled').waitFor({timeout});
  }
};

module.exports.after = async (page, number, cell) => {
  if (number === 7 && cell.id === 'iterate') {
    const output = page.locator('#rlp7Output-iterate');
    const before = await output.innerText();
    await page.locator('#rlp7Cell-iterate button[data-cell="iterate"]').click();
    await page.locator('#rlp7CellState-iterate').filter({hasText: '运行完成'}).waitFor();
    assert.equal(await output.innerText(), before, 'Re-running policy iteration must start at π₀');
  }
  if ((number === 19 || number === 20) && cell.id === 'update') {
    const prefix = labs[number];
    await page.locator('[data-' + prefix + '-visual="train-reset"]').click();
    assert.equal(await page.locator('#coursesPage .ml-code-output.stale').count(), 3);
    assert.match(await page.innerText('#' + prefix + 'RunNotice-data'), /训练数据已改变/);
    await page.locator('#' + prefix + 'Cell-update button[data-cell="update"]').click();
    assert.match(await page.innerText('#' + prefix + 'RunNotice-update'), /请先运行①/);
  }
};
