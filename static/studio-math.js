'use strict';
(() => {
  const {MLGradientCore: line, CourseSixCore: knn, NNNeuronCore: neuron,
    NNConvolutionCore: conv, NNEmbeddingCore: embedding, NNAttentionCore: attention,
    NNLanguageCore: language, NNDiffusionCore: diffusion, RLQLearningCore: rl} = window;
  const fmt = (v, n = 3) => String(Number(v.toFixed(n)));
  const pct = v => fmt(v * 100, v < 0.0001 || v > 0.9999 ? 6 : 2) + '%';
  const vec = a => '(' + a.map(x => fmt(x)).join(', ') + ')';
  const card = (title, body) => `<section class="lab-card"><h2>${title}</h2>${body}</section>`;
  const pair = (a, b) => `<div class="lab-grid">${a}${b}</div>`;
  const result = text => `<div class="lab-result">${text}</div>`;
  const more = (title, body) => `<details class="sm-proof"><summary>${title}</summary>${body}</details>`;
  const note = text => `<p class="lab-note">${text}</p>`;
  const table = (labels, rows) => `<div class="sm-scroll"><table><thead><tr>${labels.map(t =>
    `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${rows.map(row =>
    `<tr>${row.map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const slider = (name, label, value, min, max, step) =>
    `<label class="sm-slider">${label}<span>${value}</span>
    <input name="${name}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
  const select = (name, label, choices, value) => `<label>${label}
    <select name="${name}">${choices.map(([v, title]) =>
      `<option value="${v}" ${v === value ? 'selected' : ''}>${title}</option>`).join('')}</select></label>`;
  const button = (name, text, secondary = false) =>
    `<button type="button" data-sm="${name}" class="${secondary ? 'secondary' : ''}">${text}</button>`;

  // Each experiment keeps its own controls in place while the output changes.
  function experiment(root, signal, controls, paint, act) {
    root.innerHTML = controls + '<div class="sm-live" aria-live="polite"></div>';
    const live = root.lastElementChild;
    const input = name => root.querySelector(`[name="${name}"]`);
    const values = () => Object.fromEntries([...root.querySelectorAll('[name]')].map(el =>
      [el.name, el.type === 'range' ? el.valueAsNumber : el.value]));
    const draw = () => {
      if (signal.aborted) return;
      root.querySelectorAll('.sm-slider input').forEach(el => { el.previousElementSibling.textContent = el.value; });
      const expanded = [...live.querySelectorAll('.sm-proof[open]')].map(el => el.firstElementChild.textContent);
      live.innerHTML = paint(values());
      live.querySelectorAll('.sm-proof').forEach(el => {
        el.open = expanded.includes(el.firstElementChild.textContent);
      });
    };
    root.addEventListener('input', e => {
      if (e.target.name) draw();
    }, {signal});
    root.addEventListener('click', e => {
      const name = e.target.closest('[data-sm]')?.dataset.sm;
      if (!name) return;
      const restoreFocus = live.contains(document.activeElement);
      act(name, values(), input, draw);
      draw();
      if (restoreFocus) {
        const target = live.querySelector(`[data-sm="${name}"]`) || live.querySelector('.route-actions button');
        target?.focus({preventScroll: true});
      }
    }, {signal});
    draw();
  }

  function chart(title, content, view = '0 0 360 230') {
    return `<svg class="sm-chart" viewBox="${view}" role="img" aria-label="${title}">${content}</svg>`;
  }
  const segment = (x1, y1, x2, y2, color, dashed = false) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2"
      ${dashed ? 'stroke-dasharray="5 4"' : ''}/>`;
  const dot = (x, y, r, color) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
  const text = (x, y, title) => `<text x="${x}" y="${y}" text-anchor="middle">${title}</text>`;
  const violet = '#7052bc', teal = '#138277', grid = '#e2dfee', orange = '#b55422';

  // The miniature models always use the same values as the calculation below.
  function diagram(title, picture, caption, height = 160) {
    return `<figure class="model"><svg viewBox="0 0 520 ${height}" role="img" aria-label="${title}">${picture}</svg>
      <figcaption>${caption}</figcaption></figure>`;
  }
  function lossCurve(rows, index) {
    index = Math.min(index, rows.length - 1);
    const current = rows[index];
    const span = Math.max(2.4, ...rows.map(r => Math.abs(r.b - 3))) * 1.04;
    const x = b => 260 + 202 * (b - 3) / span;
    const y = loss => 158 - 133 * (loss - .4) / (span * span);
    const curve = Array.from({length:81}, (_,i) => {
      const b = 3 + span * (i/40 - 1);
      return x(b) + ',' + y((b - 3)**2 + .4);
    });
    const path = rows.slice(0,index+1);
    return diagram('损失曲线与参数更新轨迹',
      text(260, 22, '第 ' + index + ' 步 · b = ' + fmt(current.b) + ' · 损失 ' + fmt(current.loss)) +
      segment(26,158,494,158,grid) + text(492,181,'起点 b') +
      segment(260,40,260,158,grid,true) + text(260,181,'最低点 3') +
      `<polyline points="${curve.join(' ')}" stroke="${violet}" stroke-width="3" fill="none"/>` +
      path.map((r,i) => (i ? segment(x(path[i-1].b),y(path[i-1].loss),x(r.b),y(r.loss),teal,true) : '') +
        dot(x(r.b),y(r.loss),4,teal)).join('') + dot(x(current.b),y(current.loss),7,orange),
      '橙点越低，预测错得越少。谷底对应的起点是 3 米。',194);
  }
  function attentionFlow(words, weights, q, masked = false) {
    const lines = words.map((w,i) => {
      const x = 80 + i * 180, hidden = masked && i > q;
      const width = 1 + weights[i]*25;
      return `<path d="M${x} 48 Q${x} 91 260 114" fill="none" stroke="${hidden ? '#aaabbd' : i === 1 ? teal : violet}"
        stroke-opacity=".68" stroke-width="${width}" ${hidden ? 'stroke-dasharray="4 4"' : ''}/>` +
        text(x,23,w) + text(x,42,hidden ? '被遮住 · 0%' : fmt(weights[i]*100,1)+'%');
    }).join('');
    return diagram('各词汇入查询位置的注意力权重', lines + dot(260,115,7,teal) +
      text(260,145,'汇入「'+words[q]+'」'),
      '线越粗，分到的权重越大。' + (masked ? q === words.length-1 ? '最后一个位置之前的词都已出现，没有需要遮住的部分。' : '虚线不传递信息。遮住未来后，只在可见的词之间重新分配权重。' :
        '汇总时，权重大的词占的份额更大。'));
  }
  function sampling(r) {
    let start = 0;
    const strips = r.p.map((p,i) => {
      const x = 22 + start*476;
      start += p;
      return `<rect x="${x}" y="44" width="${p*476}" height="36" fill="${['#9eb5d5','#cc9e61',violet,teal,'#b66279'][i]}"/>` +
        (p>.14 ? text(x+p*238,104,language.words[i]) : '');
    });
    const u = 22 + r.u * 476;
    return diagram('候选词的概率区间和随机落点', strips.join('') +
      text(260,21,'随机数 '+fmt(r.u,4)+' 落在「'+r.word+'」的区间内') +
      segment(u,33,u,86,'#25233a') + dot(u,33,4,'#25233a') + text(12,66,'0') + text(508,66,'1'),
      '温度改变色带的长度，种子改变黑线的位置。黑线落在哪一段，就选哪个词。',116);
  }
  function delivery(test) {
    const {state, preferred, q} = test;
    const road = (from,action,x,y,endX,endY) => {
      const active = state === from && preferred === action;
      return `<path d="M${x} ${y} L${endX} ${endY}" stroke="${active ? teal : '#c7c6db'}" stroke-width="${active?6:3}"/>` +
        dot(endX,endY,5,active?teal:violet);
    };
    const place = (key,x,y) => dot(x,y,9,state===key?orange:violet) +
      text(x,y+27,rl.labels[key]+(state===key?' · 在这里':''));
    return diagram('路口与前厅的送书路线及各行动估计',
      road('corner','near',52,92,148,26) + road('corner','hall',52,92,264,92) +
      road('hall','counter',264,92,378,26) + road('hall','locker',264,92,378,158) +
      place('corner',52,92) + place('hall',264,92) +
      text(213,30,'转交 '+fmt(q.corner.near)) + text(165,81,'走到前厅 '+fmt(q.corner.hall)) +
      text(447,30,'柜台 '+fmt(q.hall.counter)) + text(447,162,'自助点 '+fmt(q.hall.locker)),
      '橙点是你，绿线是推荐路线。按钮标的是眼前奖励，路线标的是预计能拿到的累计回报。',182);
  }

  window.Studio.register(17, (root, signal) => {
    const initial = line.evaluate(2, 1);
    experiment(root, signal, card('小车从哪里出发？每秒走多远？',
      pair(slider('w', '速度 w（米/秒）', 2, 0, 4, 0.25), slider('b', '起点 b（米）', 1, 0, 6, 0.5)) +
      note('绿点是实测位置，紫线是你的预测。让线尽量贴近点。')), ({w, b}) => {
      const m = line.evaluate(w, b), x = t => 30 + 50 * t, y = p => 200 - p * 6;
      const plot = [0, 10, 20, 30].map(v => segment(30, y(v), 330, y(v), grid) + text(14, y(v) + 4, v)).join('') +
        [0, 1, 2, 3, 4, 5, 6].map(t => text(x(t), 218, t + 's')).join('') +
        segment(x(0), y(initial.b), x(6), y(6 * initial.w + initial.b), '#9991b1', true) +
        segment(x(0), y(b), x(6), y(w * 6 + b), violet) +
        m.rows.map(r => segment(x(r.x), y(r.y), x(r.x), y(r.prediction), orange) +
          dot(x(r.x), y(r.y), 5, teal)).join('') + dot(x(6), y(w * 6 + b), 5, violet);
      return pair(card('位置随时间变化', chart('小车实测位置、起始预测和当前预测', plot) +
        note('橙线越短，预测越准。虚线是原来的预测。') +
        result(`第 6 秒预测　${w} × 6 + ${b} = <b>${w * 6 + b} 米</b>`) +
        note('第 6 秒没有测量值。小车一旦减速，匀速外推就可能偏远。')),
      card('每行误差 = 预测 − 实测', table(['秒', '实测 m', '预测 m', '误差 m'],
        m.rows.map(r => [r.x, r.y, r.prediction, r.error])) +
        result(`均方误差　${initial.loss} → <b>${fmt(m.loss)} m²</b>`) +
        note('五个误差分别平方后取平均。数值越小，这条线越贴合这组数据。')));
    });
  });

  window.Studio.register(18, (root, signal) => {
    experiment(root, signal, card('卡片尺寸', select('k', '参与投票的邻居数 K', knn.ks.map(k => [k, k]), 3) + pair(
      slider('x', '卡片宽 x（厘米）', 7, 2, 12, 0.1), slider('y', '卡片高 y（厘米）', 4, 1, 9, 0.1))), ({x, y, k}) => {
      const {neighbors, votes, label} = knn.predict(knn.build(knn.train, {k: Number(k)}), {x, y});
      const groups = ['甲', '乙'], p = neighbors[0];
      const X = a => 50 + 24 * (a - 2), Y = b => 208 - 24 * (b - 1);
      const plot = [2, 4, 6, 8, 10, 12].map(v => segment(X(v), 16, X(v), 208, grid) + text(X(v), 224, v)).join('') +
        [1, 3, 5, 7, 9].map(v => segment(50, Y(v), 290, Y(v), grid) + text(30, Y(v) + 4, v)).join('') +
        neighbors.map(r => segment(X(x), Y(y), X(r.x), Y(r.y), '#aca2c8', true)).join('') +
        knn.train.map(r => dot(X(r.x), Y(r.y), 5, r.label ? teal : violet)).join('') +
        neighbors.map(r => text(X(r.x) + 15, Y(r.y) - 4, r.id)).join('') +
        `<circle cx="${X(x)}" cy="${Y(y)}" r="7" fill="none" stroke="${orange}" stroke-width="3"/>`;
      return pair(card('橙圈是待分卡片 Q' + vec([x, y]), chart('宽为横轴，高为纵轴，虚线连接参与投票的样本', plot) +
        note('横轴是宽，纵轴是高。紫点为甲，绿点为乙，橙圈是 Q。两轴均用厘米，距离相同按原样本序号。')),
      card('邻居的选票', result(`只看最近一张判为${groups[p.label]}。取 ${k} 张时，甲 ${votes[0]} 票，乙 ${votes[1]} 票 → <b>${groups[label]}</b>`) +
        table(['编号', '宽、高', '距离', '选票'], neighbors.map(r => [r.id, vec([r.x, r.y]), fmt(r.distance), groups[r.label]])) +
        note(`${p.id} 到 Q 的距离 = √[ (${p.x}−${x})² + (${p.y}−${y})² ] ≈ ${fmt(p.distance)} 厘米。`)));
    });
  });

  window.Studio.register(19, (root, signal) => {
    const rates = [0.05, 0.25, 0.5, 0.9, 1, 1.1];
    const initial = line.evaluate(2, 1), reference = line.step(2, 1, 0.05, 'scalar').after;
    let revealed = false;
    experiment(root, signal, card('小车速度固定为 2 米每秒',
      pair(select('rate', '步长', rates.map(v => [v, v]), 0.05),
        slider('iteration','查看第几步',0,0,6,1)) +
      `<details class="sm-guess"><summary>自己算第一步</summary>
      <p>出发位置 b = 1，五次预测误差是 ${initial.rows.map(r => r.error).join('、')}。这里的梯度等于误差均值的两倍，即 ${initial.gb}。新起点 = 原起点 − 步长 × 梯度。</p>
      <div class="lab-row"><label>试算下一步 b<input type="number" step="any" name="guess" placeholder="填入你的结果"></label>
      ${button('check', '核对这一步')}</div></details>`),
    ({rate, guess, iteration}) => {
      const alpha = Number(rate);
      const rows = line.train({mode: 'scalar', alpha, target: 6}).history;
      const graph = lossCurve(rows, iteration) +
        (iteration >= rows.length ? note('已经到达最低点，梯度为 0，后面的步骤停在这里。') : '');
      const history = card('每一步都重新计算梯度', table(['步', '起点 b', '损失'], rows.map(r => [r.iteration, fmt(r.b, 5), fmt(r.loss, 5)])));
      if (!revealed) return graph + pair(card('比较六步后的距离',
        result(alpha === 0.5 ? '第一步恰好到了谷底，梯度变成 0。' :
          `从起点 1 到谷底 3 的距离是 2。第 ${iteration} 步的距离是 ${fmt(Math.abs(rows[iteration].b-3))}。`) +
        note('把步长换成 0.5、1 和 1.1，分别拖到第 6 步。图会自动缩放，比一比损失数字。')), history);
      revealed = false;
      if (!guess || !Number.isFinite(Number(guess))) return graph + result('请先输入你预计的新起点。');
      const step = line.step(2, 1, alpha, 'scalar');
      const trend = alpha === 1 ? '持续在两边来回跳动' : alpha > 1 ? '越跳越远' :
        alpha > 0.5 ? '越过最低点后逐步靠近' : alpha === 0.5 ? '一步到达最低点' : '逐步靠近最低点';
      return graph + pair(card('第一步', result(`1 − ${rate} × (${initial.gb}) = <b>${fmt(step.after.b)}</b>。${Math.abs(Number(guess) - step.after.b) < 1e-8 ? '预测正确。' : '和预测不同，注意减去负数的方向。'}`) +
        `<p>损失　${initial.loss} → ${fmt(step.after.loss)}</p>` +
        note(`对照步长 0.05，第一步到 b=${reference.b}，损失 ${fmt(reference.loss)}。这组数据的均方误差为 (b−3)² + 0.4，最低点在 b=3。当前步长会${trend}。一次下降不能证明已经收敛。`)),
      history);
    }, (name, values, input) => { revealed = true; input('iteration').value = 1; });
  });

  window.Studio.register(20, (root, signal) => {
    const preset = {...neuron.defaults, b: -4};
    experiment(root, signal, card('温室自动浇水', `<div class="sm-fields">${neuron.fields.map(f =>
      slider(f.key, f.label, preset[f.key], f.min, f.max, f.step)).join('')}</div>` +
      button('shift', '改变偏置 → −4.25') + ' ' + button('reset', '还原初值', true)), values => {
      const r = neuron.evaluate(values), base = neuron.evaluate(preset);
      const verdict = s => s.decision ? '浇水' : '暂不浇水';
      const flow = segment(132,27,245,83,violet) + segment(132,83,245,83,violet) + segment(132,139,245,83,violet) +
        segment(245,83,391,83,teal) + dot(245,83,9,teal) + dot(391,83,7,r.decision?teal:orange) +
        text(70,31,'干燥 '+r.contribution1) + text(70,87,'炎热 '+r.contribution2) + text(70,143,'偏置 '+r.b) +
        text(245,60,'相加 '+r.z) + text(392,60, pct(r.p)) + text(392,113,verdict(r));
      return diagram('两项贡献与偏置相加后决定是否浇水',flow,
        '读数乘以权重，再加偏置。总和达到 0，分数就达到 50%，浇水启动。') +
        more('查看每项读数的贡献与计算公式', pair(card('每项贡献 = 读数 × 权重', table(['来源', '读数', '权重', '贡献'], [
        ['干燥', r.x1, r.w1, r.contribution1], ['炎热', r.x2, r.w2, r.contribution2]]) +
        result(`z = ${r.contribution1} + (${r.contribution2}) + (${r.b}) = <b>${r.z}</b>`)),
      card('分数达到 50% 就浇水', `<p>σ(z) = 1 / (1 + exp(−z)) ≈ ${fmt(r.p, 5)}</p>
        <div class="sm-meter"><div style="width:${r.p * 100}%"></div></div>` +
        result(`初始 ${pct(base.p)} · ${verdict(base)} → <b>${pct(r.p)} · ${verdict(r)}</b>`) +
        note('偏置整体移动分数，权重决定读数变化的影响。这是手工参数的教学模型，未用温室数据校准。'))));
    }, (name, values, input) => {
      if (name === 'shift') input('b').value = -4.25;
      else for (const [key, value] of Object.entries(preset)) input(key).value = value;
    });
  });

  function matrix(values, cell) {
    return `<div class="sm-matrix" style="--cols:${values[0].length}">${values.map((row, i) =>
      row.map((v, j) => cell(v, i, j)).join('')).join('')}</div>`;
  }
  window.Studio.register(21, (root, signal) => {
    let row = 2, col = 2, pattern, input;
    experiment(root, signal, card('一张图，两种检测方向', `<div class="lab-row">${
      select('image', '输入图案', [['vertical', '竖线'], ['horizontal', '横线'], ['cross', '十字']])}${
      select('kernel', '3 × 3 卷积核', [['line', '检测竖线'], ['horizontal', '检测横线'], ['edge', '检测竖边缘']])}${
      select('stride', '步幅', [[1, '1 格'], [2, '2 格']])}${button('reset', '还原图案', true)}</div>`), ({image, kernel, stride}) => {
      if (image !== pattern) {
        pattern = image;
        input = conv.image(pattern);
      }
      const weights = conv.kernels[kernel].weights, s = Number(stride);
      const map = conv.convolve(input, weights, 0, s);
      row = Math.min(row, map.length - 1);
      col = Math.min(col, map[0].length - 1);
      const p = conv.patch(input, weights, row, col, 0, s);
      const inputGrid = matrix(input, (v, i, j) =>
        `<button type="button" data-sm="pixel-${i},${j}" aria-label="输入第${i + 1}行第${j + 1}列，像素${v}"
         class="${v ? 'sm-ink' : ''} ${p.terms.some(t => t.r === i && t.c === j) ? 'sm-focus' : ''}">${v}</button>`);
      const outputGrid = matrix(map, (v, i, j) => `<button type="button" data-sm="${i},${j}"
        aria-pressed="${i === row && j === col}" aria-label="第${i + 1}行第${j + 1}列，响应${v}"
        class="${v > 0 ? 'sm-ink' : v < 0 ? 'sm-neg' : ''}">${v}</button>`);
      const terms = p.terms.map(t => `<span>${t.pixel} × (${t.weight})</span>`).join('');
      const other = kernel === 'line' ? 'horizontal' : 'line';
      const compare = conv.patch(input, conv.kernels[other].weights, row, col, 0, s);
      return pair(card('8 × 8 输入与 ' + map.length + ' × ' + map[0].length + ' 特征图',
        `<div class="sm-grids"><figure><figcaption>原图 · 点格子改笔画</figcaption>${inputGrid}</figure><figure><figcaption>特征图 · 点格子查来源</figcaption>${outputGrid}</figure></div>` +
        note('点输入格切换 0 和 1，点特征图选位置。橙框标出对应的九个像素。紫色为正响应，浅橙为负。')),
      card(`第 ${row + 1} 行，第 ${col + 1} 列`, `<div class="sm-products">${terms}</div>` +
        result(`九项相加得 <b>${p.value}</b>。同一窗口换成${other === 'line' ? '竖线' : '横线'}核，得 ${compare.value}。`) +
        note('本例沿用卷积网络常见的互相关计算，核不翻转，不补零，无偏置。响应大说明局部图案匹配，不等于整幅图的类别。')));
    }, name => {
      if (name === 'reset') input = conv.image(pattern);
      else if (name.startsWith('pixel-')) {
        const [i, j] = name.slice(6).split(',').map(Number);
        input[i][j] = 1 - input[i][j];
      } else [row, col] = name.split(',').map(Number);
    });
  });

  // Count word occurrences using a small visible dictionary. Remaining letters are separate features.
  const tokenize = text => text.toLowerCase().match(/星期五|周五|下午|午后|篮球|比赛|球赛|体育馆|举行|取消|图书馆|[\p{L}\p{N}]/gu) || [];
  function similarity(a, b) {
    const x = tokenize(a), y = tokenize(b);
    if (!x.length || !y.length) return null;
    const words = [...new Set([...x, ...y])];
    const counts = tokens => words.map(w => tokens.filter(v => v === w).length);
    const left = counts(x), right = counts(y);
    return {...embedding.cosine(left, right), words, left, right};
  }
  window.Studio.register(22, (root, signal) => {
    const fixed = '周五下午篮球比赛在体育馆举行';
    const cases = {negate: '周五下午篮球比赛不在体育馆举行', same: '星期五午后，体育馆将举办篮球赛', swap: '周五下午篮球比赛在图书馆举行'};
    const angle = v => Math.acos(Math.min(1,Math.max(0,v)));
    experiment(root, signal, card('给两条通知做对照', pair(
      `<label class="sm-notice">通知 A<input name="a" maxlength="80" value="${fixed}"></label>`,
      `<label class="sm-notice">通知 B<input name="b" maxlength="80" value="${cases.negate}"></label>`) +
      `<div class="lab-row">${button('negate', '还原否定句', true)}${button('same', '换种说法')}${button('swap', '改地点', true)}</div>`),
    ({a, b}) => {
      const r = similarity(a, b);
      if (!r) return result('两条通知都要包含文字或数字。零向量没有可比较的方向。');
      const theta = angle(r.value);
      const picture = segment(170,130,366,130,violet) +
        segment(170,130,170+116*Math.cos(theta),130-116*Math.sin(theta),teal) +
        dot(170,130,4,orange) + text(390,135,'A') +
        text(170+116*Math.cos(theta),113-94*Math.sin(theta),'B') +
        text(415,62,fmt(theta*180/Math.PI,1)+'°');
      return result(`当前用词相似度　<b>${fmt(r.value,4)}</b>（越接近 1，用词越相似）`) + diagram('两条通知的词频向量夹角',picture,
        '把两个向量放在同一平面，只看夹角，线长不代表字数。夹角越小，词频分布越相似。') +
        more('把句子拆成词，核对相似度的计算', pair(card('当前余弦相似度', result(`<b>${fmt(r.value, 4)}</b> = ${r.dot} ÷ (${fmt(r.normA)} × ${fmt(r.normB)})，各项显示近似值。`) +
        `<p>对照原句与否定句，余弦为 ${fmt(similarity(fixed, cases.negate).value, 4)}。只加一个“不”就能推翻原来的地点。</p>` +
        note(`方向完全相同时，夹角是 0°，余弦是 1。若连一个共用词都没有，夹角是 90°，余弦是 0。这种比较没有考虑语序。`)),
      card('把文字变成词频向量', `<div class="sm-words">${r.words.map((word, i) =>
        `<span class="${r.products[i] ? 'sm-shared' : ''}">${word}　${r.left[i]} × ${r.right[i]}</span>`).join('')}</div>` +
        note('每个词占一维。把 A、B 中各自出现的次数相乘，求和得到分子。使用小词典，其余文字逐字计数，忽略标点。'))));
    }, (name, values, input) => { input('a').value = fixed; input('b').value = cases[name]; });
  });

  function projections() {
    const words = Object.entries(attention.embeddings).map(([word, x]) => word + vec(x));
    return `<details class="sm-projections"><summary>怎么从词算出 Q、K、V？</summary>
      <p>先查表，得到${words.join('、')}。把每个词的两个数记为 (u, v)。</p>
      <p>本例固定用 Q = (u+v, v)，K = (u, u+v)，V = (u+0.5v, v)。用 Q 和各个 K 算匹配程度，再按权重汇总各个 V。</p></details>`;
  }
  window.Studio.register(23, (root, signal, {verb:initialVerb} = {}) => {
    let changed = false;
    const share = v => fmt(v * 100, 1) + '%';
    experiment(root, signal, card('查询位置决定哪个词接收信息', `<div class="lab-row">${
      select('verb', '中间词', [['阅读', '阅读'], ['整理', '整理']], initialVerb)}${
      select('query', '查询位置', [[0, '学生'], [1, '中间词'], [2, '图书']], 2)}</div>`), ({verb, query}) => {
      const q = Number(query), r = attention.row(verb, q);
      const other = attention.row(verb === '阅读' ? '整理' : '阅读', q);
      if (verb === '整理') changed = true;
      const terms = r.words.map((word, j) => [word, vec(r.K[j]), fmt(r.dot[j]) + ' / √2', share(r.alpha[j])]);
      const compare = changed
        ? `从「${other.words[1]}」换成「${verb}」，查询词的查表向量 ${vec(other.X[q])} → ${vec(r.X[q])}。
           中间词的点积 ${other.dot[1]} → ${r.dot[1]}，权重 ${share(other.alpha[1])} → ${share(r.alpha[1])}。
           它贡献的向量 ${vec(other.contributions[1])} → ${vec(r.contributions[1])}，原输出是 ${vec(other.output)}。`
        : `查询词的查表向量是 ${vec(r.X[q])}。先猜一猜，再把中间词换成「整理」，比较两次计算。`;
      return attentionFlow(r.words, r.alpha, q) +
        result(`「${r.words[q]}」分给中间词的权重：${verb === '阅读' ? '阅读 ' + share(r.alpha[1]) : '阅读 ' + share(other.alpha[1]) + ' → 整理 ' + share(r.alpha[1])}`) + more('查看注意力的计算过程', projections() + pair(card('用查询向量找匹配的词',
        `<p>Q 代表当前位置要找的信息，K 代表各词可供匹配的特征。把 Q = ${vec(r.q)} 与每行 K 对应项相乘再求和，得到点积。除以 √2 得到分数，再把分数换成总和为 1 的权重。</p>` +
        table(['来源', 'K', '分数 s', '权重'], terms) +
        note(`权重 = exp(s) / 所有 exp(s) 之和。例如第一行 s ≈ ${fmt(r.score[0])}，权重约 ${share(r.alpha[0])}。这是固定参数的单头教学计算，没有读取聊天模型内部状态。`)),
      card('用权重汇总 V', note('V 是每个词准备传出的信息。把它的每个分量乘以该词的权重，就得到它对结果的贡献。') + table(['词', 'V', '权重 × V'], r.words.map((w, j) =>
        [w, vec(r.V[j]), vec(r.contributions[j])])) +
        result(`逐列相加得到「${r.words[q]}」的输出　<b>${vec(r.output)}</b>`) + note(compare))));
    });
  });

  // A third residual coordinate prevents two-dimensional LayerNorm from hiding most variation.
  function normalize(x) {
    const mean = x.reduce((s, v) => s + v, 0) / x.length;
    const variance = x.reduce((s, v) => s + (v - mean) ** 2, 0) / x.length;
    return x.map(v => (v - mean) / Math.sqrt(variance + 1e-5));
  }
  function block(row, causal) {
    const r = attention.run('阅读', causal);
    const input = [...r.X[row], 0], [a, b] = r.Z[row];
    const projected = [a, b, a - b];
    const first = normalize(input.map((v, i) => v + projected[i]));
    const ff = first.map(v => 0.5 * Math.max(v, 0));
    return {input, weights: r.weights[row], pooled: [a, b], projected, first, ff,
      output: normalize(first.map((v, i) => v + ff[i]))};
  }
  window.Studio.register(24, (root, signal) => {
    experiment(root, signal, card('比较同一句话在两种阅读范围下的结果',
      `<div class="lab-row">${select('position', '跟踪位置', [[0, '1 · 学生'], [1, '2 · 阅读'], [2, '3 · 图书']], 1)}
      ${select('mask', '能看到哪些词', [[0, '全部可见'], [1, '遮住未来']], 1)}</div>`),
    ({position, mask}) => {
      const i = Number(position), a = block(i, false), b = block(i, mask === '1');
      const stages = [['输入', 'input'], ['三个注意力权重', 'weights'], ['单头汇总', 'pooled'], ['输出投影', 'projected'],
        ['残差 + 归一化', 'first'], ['前馈', 'ff'], ['再次残差 + 归一化', 'output']];
      return attentionFlow(['学生','阅读','图书'], b.weights, i, mask === '1') +
        result(mask === '0' ? '现在每个词都能接收整句话的信息。' : i === 2 ? '读到「图书」时，三个词都已出现，遮挡不再改变结果。' :
          '模拟逐词续写：还没出现的词不能参与预测，剩下的词重新分配权重。') +
        more('逐层看向量怎样变化', projections() + pair(card('跟踪一行向量', table(['环节', '全部可见', mask === '1' ? '遮住未来' : '全部可见'],
        stages.map(([label, key]) => [label, vec(a[key]), vec(b[key])]))),
      card('从查表到这一层的输出',
        result(mask === '0' ? '两边条件相同。打开遮挡后再比较。' : i === 2 ? '最后一词没有未来，权重和输出都不变。' :
          `先排除第 ${i === 0 ? '2、3' : '3'} 个词，再做 Softmax。被挡位置权重为 0，可见位置的权重和为 1。`) +
        `<p>① 输入向量补一个 0，用前两维算 Q、K、V。Softmax 把可见词的 exp(Q·K / √2) 除以它们的总和。用这些权重汇总 V 得 (a, b)，回投成 (a, b, a−b)。</p>
        <p>② 把投影与原输入相加，再做层归一化。前馈把负数置零并乘 0.5，结果加回前馈输入后再次归一化。</p>` +
        note('归一化即每项减均值，再除以 √(方差 + 0.00001)。只演示一层固定权重的单头结构，省略位置编码、多头、堆叠和词表输出。'))));
    });
  });

  window.Studio.register(25, (root, signal) => {
    const prefix = ['今天', '学校', '举行'];
    experiment(root, signal, card('今天　学校　举行　____',
      pair(select('temperature', '温度 T', [0.5, 1, 2].map(t => [t, t]), 2),
        slider('seed', '种子', 1200, 0, 2000, 1)) +
      note('温度控制各个词的机会有多悬殊。种子用来重现同一次抽样。')), ({temperature, seed}) => {
      const r = language.generateStep(prefix, 'sample', Number(temperature), seed);
      const base = language.generateStep(prefix, 'sample', 0.5, seed);
      const best = language.choose(r.p, 'greedy');
      let total = 0;
      const rows = language.words.map((w, j) => {
        const start = total;
        total += r.p[j];
        return [w, r.z[j], pct(r.p[j]), `${fmt(start, 5)}–${fmt(total, 5)}${j === r.index ? ' ◀' : ''}`];
      });
      const sentence = r.word === '〈结束〉' ? '抽到了结束符，句子停在「今天学校举行」' : `今天学校举行 <b>${r.word}</b>`;
      return result(`${sentence}　·　概率最高的是「${language.words[best]}」`) + sampling(r) + more('对照每个候选词的概率和抽样区间', pair(card('按词表顺序分配区间', table(['候选', '分数', '概率', '抽样区间'], rows) +
        note('每个分数除以 T，再取指数并归一化。温度升高时概率分布变平，最高分的候选仍排第一。')),
      card('取最大值和随机抽样', `<p>只取最高概率　<b>${language.words[best]}</b>（${pct(r.p[best])}）</p>
        <p>种子 ${seed} 产生随机数 ${fmt(r.u, 6)}。按从左到右的累计概率，取第一个超过它的词。</p>` +
        result(`本次抽到 <b>${r.word}</b><br>同一种子、T = 0.5 时抽到 ${base.word}，当时运动会的概率为 ${pct(base.p[2])}。`) +
        note('五个候选和分数来自固定小模型。区间左闭右开，判断用未舍入值。相同前缀、参数和种子可重现这一次抽样。'))));
    });
  });

  function cloud(title, points) {
    const axes = segment(0, 75, 220, 75, grid) + segment(110, 0, 110, 150, grid);
    const dots = points.map(([x, y]) => dot(110 + 23 * x, 75 - 23 * y, 2.5, x < 0 ? teal : violet)).join('');
    return `<figure>${chart(title, axes + dots, '0 0 220 150')}<figcaption>${title}</figcaption></figure>`;
  }
  function trace(model, seed) {
    const steps = [];
    steps[diffusion.T] = diffusion.noisePoints(seed);
    for (let t = diffusion.T; t > 0; t--) steps[t - 1] = diffusion.reverse(model, steps[t], t).next;
    return steps;
  }
  window.Studio.register(29, (root, signal) => {
    const model = diffusion.init(), start = diffusion.loss(model);
    const samples = diffusion.real.slice(0, 64);
    const traces = {};
    let frame = null, finish;
    signal.addEventListener('abort', () => cancelAnimationFrame(frame), {once: true});
    experiment(root, signal, card('训练一个预测噪声的小网络', pair(
      slider('t', '噪声时刻 t', 12, 0, diffusion.T, 1), select('seed', '随机种子', [[17, 17], [23, 23]])) +
      `<div class="lab-row">${button('train', '开始训练')}<progress max="${diffusion.MAX}" value="0" aria-label="训练进度"></progress>
      <span class="sm-updates">0 / ${diffusion.MAX} 次更新</span></div>` +
      note('小网络要学的是每个点偏离了多少。')),
    ({t, seed}) => {
      const noise = diffusion.noisePoints(Number(seed));
      const noisy = samples.map((point, i) => diffusion.corrupt(point, t, noise[i]));
      const forward = card('加噪 · 从 0 往 24 拖动',
        `<div class="sm-clouds">${cloud('原始样本', samples)}${cloud('加噪 t = ' + t, noisy)}</div>` +
        more('查看第一个点的加噪计算',result(`第一个点的横坐标<br>${fmt(Math.sqrt(diffusion.ab[t]))} × (${fmt(samples[0][0])}) +
          ${fmt(Math.sqrt(1 - diffusion.ab[t]))} × (${fmt(noise[0][0])}) ≈ <b>${fmt(noisy[0][0])}</b>`)));
      if (model.step < diffusion.MAX) return forward + more('训练前的随机点和误差', card('生成方向　24 → 0',
        cloud('起点 · 64 个随机点', noise) +
        result(`初始噪声预测均方误差 ${fmt(start, 6)}。训练完成后才能观察反向生成。`)));
      const path = traces[seed], other = seed === '17' ? 23 : 17;
      const final = diffusion.summarize(path[0]), control = diffusion.summarize(traces[other][0]);
      return card('生成方向 · 从 24 往 0 拖动',
        `<div class="sm-clouds">${cloud('正在去噪 · t = ' + t, path[t])}${cloud('生成终点 t = 0', path[0])}</div>` +
        note('从独立的标准正态起点开始，每步用预测噪声估计干净点，再重组到下一时刻。过程不读取原始点的坐标。') +
        result(`训练集噪声均方误差　${fmt(start, 6)} → <b>${fmt(finish, 6)}</b>`)) + more('回看加噪过程与两次生成的数据', forward +
        card('同一网络，换一批起始噪声', table(['种子', '当前 t 的第一个点', '最终左侧', '最终右侧'], [
          [seed, vec(path[t][0]), final.left, final.count - final.left],
          [other, vec(traces[other][t][0]), control.left, control.count - control.left]]) +
          note('左侧指横坐标小于 0。随机种子改变具体落点，学到的两团结构可以相似。两侧点数只描述分布，不能单独评价生成质量。')));
    }, (name, values, input, draw) => {
      const btn = root.querySelector('[data-sm="train"]');
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
        btn.textContent = '继续训练';
        return;
      }
      btn.textContent = '暂停训练';
      function batch() {
        if (signal.aborted) return;
        diffusion.advance(model, 40);
        root.querySelector('progress').value = model.step;
        root.querySelector('.sm-updates').textContent = `${model.step} / ${diffusion.MAX} 次更新`;
        if (model.step < diffusion.MAX) {
          frame = requestAnimationFrame(batch);
          return;
        }
        frame = null;
        finish = diffusion.loss(model);
        traces[17] = trace(model, 17);
        traces[23] = trace(model, 23);
        window.Studio.hint(root,'训练好了。把时刻从 24 往 0 拖，看随机点怎样聚成两团。');
        input('t').value = 24;
        btn.textContent = '已完成训练';
        btn.disabled = true;
        draw();
      }
      frame = requestAnimationFrame(batch);
    });
  });

  function replay(actions, nearReward) {
    const q = rl.zero(), rows = [];
    q.hall.counter = 3;
    let state = 'corner';
    for (const action of actions) {
      const event = rl.transition(state, action);
      if (action === 'near') event.reward = nearReward;
      const step = rl.calculate(q, event);
      q[state][action] = step.value;
      rows.push(step);
      state = step.terminated ? 'corner' : step.next;
    }
    return {q, rows, state, preferred: rl.greedy(q, state)};
  }
  window.Studio.register(32, (root, signal) => {
    const actions = [];
    experiment(root, signal, card('帮图书馆送一本书',
      '<div class="reward-controls">' + slider('reward', '就近转交奖励', -1, -2, 6, 0.5) +
      button('reset', '清空经历', true) + '</div>'), ({reward}) => {
      const base = replay(actions, 2), test = replay(actions, reward);
      const last = test.rows.at(-1);
      const choices = rl.actions[test.state].map(action => {
        const value = action === 'near' ? reward : rl.transition(test.state, action).reward;
        return button(action, `${rl.names[action]}（${value > 0 ? '+' : ''}${value}）`);
      }).join('');
      const cells = rl.states.flatMap(s => rl.actions[s].map(a =>
        [rl.labels[s], rl.names[a], fmt(base.q[s][a]), fmt(test.q[s][a])]));
      const step = last ? `<p>刚才在${rl.labels[last.state]}选择${rl.names[last.action]}，得到 ${last.reward}。${
        last.terminated ? '本次送达，下一本书回路口开始。' : '进入前厅，还能接着选。'}</p>` +
        result(`目标 = ${last.terminated ? '本次奖励' : last.reward + ' + 0.9 × ' + fmt(last.nextMax)} = ${fmt(last.target)}
          <br>新 Q = ${fmt(last.old)} + 0.5 × (${fmt(last.target)} − ${fmt(last.old)}) ≈ <b>${fmt(last.value)}</b>`) :
        note('预设柜台送达的历史估计为 3，其余从 0 开始。点击动作后只更新当前状态下选中的这一项。');
      return `<div class="lab-row route-actions"><strong>现在位于${rl.labels[test.state]} · 已行动 ${actions.length} 次</strong>${choices}</div>` +
        delivery(test) + result(`在${rl.labels[test.state]}，当前推荐：<b>${rl.names[test.preferred]}</b>。${actions.length ? '调整奖励时，会用你走过的路线重新计算。' : '柜台起始估计为 3，其他行动从 0 开始。'}`) + more('查看累计回报的更新和路线比较', pair(card('这一步怎样影响估计', step +
        note('Q 是对未来折扣回报的估计。没送达时，目标还包含下一站合法动作的最高估计；送达后只用本次奖励。')),
      card('同一段经历，两套奖励规则', table(['位置', '行动', '奖励 2', '奖励 ' + reward], cells) +
        result(`在${rl.labels[test.state]}选 Q 最大的动作<br>原奖励 → ${rl.names[base.preferred]}<br>改奖励 → <b>${rl.names[test.preferred]}</b>`) +
        note('两列只改变就近转交的奖励。并列时按表中顺序选第一项。你可以主动试别的动作，观察新反馈会不会改写推荐。'))));
    }, name => {
      if (name === 'reset') actions.length = 0;
      else actions.push(name);
      const delivered = actions.filter(a => a === 'counter').length;
      window.Studio.hint(root, !actions.length ? '' :
        name === 'hall' ? '到达前厅。点「柜台送达」，看这次送达会更新哪一个数。' :
        delivered >= 2 && actions.includes('near') ? '把就近转交奖励慢慢调到 6。观察路口的绿线什么时候转向。' :
        '再从路口点「走到前厅」。送达后的奖励，什么时候能影响路口的选择？');
    });
  });
})();
