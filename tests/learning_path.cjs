const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const load = name => fs.readFileSync(__dirname + '/../static/' + name, 'utf8');
function setup(localStorage) {
  const window = {};
  vm.runInNewContext(load('learning-path.js'), {window, localStorage});
  return window.LearningPath;
}
const storage = new Map();
const path = setup({getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v)});
const ids = Array.from(path.routes, r=>r.id);
assert.deepEqual(ids.slice().sort((a,b)=>a-b), Array.from({length:24}, (_,i)=>11+i));
assert.equal(ids[0], 12);
assert.equal(ids.at(-1), 34);
assert.equal(new Set(path.routes.map(r=>r.topic)).size, 5);
for (const {id, title, guide, question} of path.routes) {
  assert.equal(guide.length, 4);
  for (const s of [title, question, ...guide]) assert.ok(s.trim(), String(id));
  if (path.prerequisites[id]) assert.ok(ids.slice(0, ids.indexOf(id)).includes(path.prerequisites[id]));
}
assert.equal(path.last(), undefined);
path.remember(32);
assert.equal(path.last().id, 32);
path.remember(999);
assert.equal(path.last(), undefined);
const unavailable = setup();
unavailable.remember(12);
assert.equal(unavailable.last(), undefined);
for (const [file, entry] of [['index.html','courses.js'], ['studio.html','studio.js']]) {
  const html = load(file);
  const i = html.indexOf('learning-path.js');
  assert.ok(i >= 0 && i < html.indexOf(entry));
}
console.log('OK: 24 lesson guides, five units, prerequisites, storage and entry points');
