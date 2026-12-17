const C = require('../public/core.js');
const assert = require('assert');

// 匈牙利演算法
const a = [[4, 1, 3], [2, 0, 5], [3, 2, 2]];
const ans = C.hungarian(a);
assert.strictEqual(ans.reduce((s, j, i) => s + a[i][j], 0), 5, 'hungarian min cost');

// 拍數與位置文字
assert.strictEqual(C.countLabel(0), '1-1');
assert.strictEqual(C.countLabel(18), '3-3');
assert.strictEqual(C.countLabel(-2), '預備');
assert.strictEqual(C.parseCount('3-3'), 18);
assert.strictEqual(C.parseCount('5'), 32);
assert.strictEqual(C.parseCount('2-9'), null);
assert.strictEqual(C.posLabel({ x: -2, y: 1.5 }, 'audience'), '左4・距台口 1.5m');
assert.strictEqual(C.posLabel({ x: -2, y: 1.5 }, 'dancer'), '右4・距台口 1.5m');
assert.strictEqual(C.posLabel({ x: 0, y: 1 }, 'audience'), '中線 0・距台口 1.0m');

// 插值與手機狀態
const ch = C.createDefault();
const [f1, f2] = C.sorted(ch);
const d0 = ch.dancers[0].id;
assert.deepStrictEqual(C.positionsAt(ch, 5)[d0], f1.pos[d0]);
assert.deepStrictEqual(C.positionsAt(ch, 16)[d0], f2.pos[d0]);
const mid = C.positionsAt(ch, 14)[d0];
assert.ok(Math.abs(mid.x - (f1.pos[d0].x + f2.pos[d0].x) / 2) < 1e-9);
assert.strictEqual(C.phaseAt(ch, 10, d0).state, 'hold');
assert.strictEqual(C.phaseAt(ch, 10, d0).countsToMove, 2);
assert.strictEqual(C.phaseAt(ch, 13, d0).state, 'move');
assert.strictEqual(C.phaseAt(ch, 100, d0).state, 'end');
console.log('示範舞碼的檢查結果：', C.runChecks(ch).map((i) => i.msg));

// 相撞 → 自動分配後消失
const ch2 = C.createDefault();
const [g1, g2] = C.sorted(ch2);
const [A, B] = ch2.dancers;
g1.pos[A.id] = { x: -1, y: 2 }; g1.pos[B.id] = { x: 1, y: 2 };
g2.pos[A.id] = { x: 1, y: 2 }; g2.pos[B.id] = { x: -1, y: 2 };
ch2.dancers.slice(2).forEach((d, i) => { g1.pos[d.id] = { x: -4 + i * 4, y: 4.5 }; g2.pos[d.id] = { x: -4 + i * 4, y: 4.5 }; });
assert.ok(C.runChecks(ch2).some((i) => i.type === 'collide' && i.fid === g2.id));
const r = C.autoAssign(ch2, g2.id);
assert.ok(r.after < r.before);
assert.ok(!C.runChecks(ch2).some((i) => i.type === 'collide' && i.fid === g2.id));

// 曲線走位：A 從 (-1,2) 走到 (1,2)，路線中點拉到 (0,3.5) → 路線會經過中點，而且可以避開相撞
g2.pos[A.id] = { x: 1, y: 2 }; g2.pos[B.id] = { x: -1, y: 2 };
g2.curve[A.id] = { x: 0, y: 3.5 };
const m = C.pathAt(g1, g2, A.id, 0.5);
assert.ok(Math.abs(m.x) < 1e-9 && Math.abs(m.y - 3.5) < 1e-9, 'curve passes through midpoint handle');
assert.ok(C.pathLength(g1, g2, A.id) > 2.5);
assert.ok(!C.runChecks(ch2).some((i) => i.type === 'collide' && i.fid === g2.id), 'curve avoids collision');

// 速度
g2.pos[A.id] = { x: -5, y: 0 }; g2.pos[B.id] = { x: 5, y: 6 }; g2.curve = {};
assert.ok(C.runChecks(ch2).some((i) => i.type === 'speed'));

// 範本：每種都要產生正確人數、在舞台內、彼此不重疊
for (const n of [3, 5, 8, 12]) {
  for (const k of Object.keys(C.TEMPLATES)) {
    const pts = C.templatePoints(k, n, { w: 10, d: 6 });
    assert.strictEqual(pts.length, n, `${k} n=${n}`);
    pts.forEach((p) => assert.ok(Math.abs(p.x) <= 5 && p.y >= 0 && p.y <= 6, `${k} in bounds ${JSON.stringify(p)}`));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) assert.ok(C.dist(pts[i], pts[j]) >= 0.5, `${k} n=${n} overlap`);
  }
}
const ch3 = C.createDefault();
const last = C.sorted(ch3)[2];
C.applyTemplate(ch3, last.id, 'circle');
assert.strictEqual(Object.keys(last.pos).length, 5);

// 鏡像
const before = JSON.stringify(last.pos);
C.mirrorFormation(ch3, last.id); C.mirrorFormation(ch3, last.id);
assert.strictEqual(JSON.stringify(last.pos).replace(/-0(?=[,}])/g, '0'), before.replace(/-0(?=[,}])/g, '0'));

// 舊版檔案升級
const old = C.normalize({ dancers: [{ id: 'x', name: 'a', color: '#fff' }], formations: [{ id: 'f', name: 'o', count: 0, trans: 0, pos: {} }] });
assert.ok(old.formations[0].curve && old.formations[0].pos.x && Array.isArray(old.flags));

console.log('ALL CORE TESTS PASSED');
assert.strictEqual(C.moveWords({ x: 0, y: 2 }, { x: 2, y: 1 }), '左前');
assert.strictEqual(C.moveWords({ x: 0, y: 2 }, { x: -2, y: 2 }), '右');
assert.strictEqual(C.moveWords({ x: 0, y: 2 }, { x: 0, y: 4 }), '後');
const chA = C.normalize(Object.assign(C.createDefault(), { absent: ['nope'] }));
assert.deepStrictEqual(chA.absent, []);
chA.absent = [chA.dancers[0].id]; chA.standIn = { [chA.dancers[0].id]: '小美' };
assert.strictEqual(C.displayName(chA, chA.dancers[0]), '代 小美');
console.log('EXTRA CORE TESTS PASSED');
assert.strictEqual(C.moveWords({ x: 0, y: 2 }, { x: 2, y: 1 }, 'audience'), '右前');
assert.strictEqual(C.moveWords({ x: 0, y: 2 }, { x: 2, y: 1 }, 'dancer'), '左前');
console.log('VIEWPOINT TESTS PASSED');
