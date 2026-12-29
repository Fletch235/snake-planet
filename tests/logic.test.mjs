import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, N, CELLS, FACES, next, cellPoint, distances, autopilot, stepTime, GRACE } from '../site/game/logic.js';

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const tick = (g) => g.advance((1 - g.p) * stepTime(g.eaten) + 1e-9);
const empty = (g) => { g.obstacles = []; g.food = null; return g; };

test('faces are right-handed', () => { for (const [n, u, v] of FACES) assert.deepEqual(cross(u, v).map((x) => x + 0), n); });

test('every step can be walked back, and neighbours touch', () => {
  for (let id = 0; id < CELLS; id++) {
    assert.equal(new Set([0, 1, 2, 3].map((d) => next(id, d).id)).size, 4);
    for (let d = 0; d < 4; d++) {
      const e = next(id, d);
      assert.equal(next(e.id, e.dir + 2).id, id);
      const a = cellPoint(id), b = cellPoint(e.id);
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.26);
    }
  }
});

test('straight on goes round the planet and comes home', () => {
  for (let d = 0; d < 4; d++) { let c = { id: 27, dir: d }; for (let k = 0; k < 4 * N; k++) c = next(c.id, c.dir); assert.deepEqual(c, { id: 27, dir: d }); }
});

test('left on screen really is left of up', () => {
  for (let id = 0; id < CELLS; id++) for (let up = 0; up < 4; up++) {
    const n = cellPoint(id), to = (d) => cellPoint(next(id, d).id).map((x, k) => x - n[k]);
    const l = cross(n, to(up)), t = to(up + 1);
    assert.ok(l[0] * t[0] + l[1] * t[1] + l[2] * t[2] > 0);
  }
});

test('turns: no reversing, two in line', () => {
  const g = empty(new Game(1));
  assert.equal(g.input('down'), false); assert.equal(g.input('up'), false);
  assert.equal(g.input('left'), true); assert.equal(g.input('right'), false);
  assert.equal(g.input('down'), true); assert.equal(g.input('left'), false);
  tick(g); assert.equal((g.heading - g.up + 4) % 4, 1);
  tick(g); assert.equal((g.heading - g.up + 4) % 4, 2);
});

test('eating grows by one and scores; the tail holds still', () => {
  const g = empty(new Game(1)); const tail = g.body.at(-1);
  g.food = next(g.body[0], g.heading).id; tick(g);
  assert.equal(g.body.length, 5); assert.equal(g.score, 10); assert.equal(g.body.at(-1), tail); assert.ok(g.food != null);
});

test('hitting an obstacle ends the game after the grace, and a turn in time saves you', () => {
  for (const save of [false, true]) {
    const g = empty(new Game(1)); g.obstacles = [next(g.body[0], g.heading).id];
    tick(g); assert.equal(g.state, 'playing');
    if (save) g.input('left');
    g.advance(GRACE + 1e-6);
    assert.equal(g.state, save ? 'playing' : 'over');
    if (!save) assert.equal(g.cause, 'obstacle');
  }
});

test('biting yourself ends the game, following your tail does not', () => {
  for (const [grow, state] of [[0, 'playing'], [4, 'over']]) {
    const g = empty(new Game(1));
    for (let k = 0; k < grow; k++) { g.food = next(g.body[0], g.heading).id; tick(g); g.food = null; }
    for (const c of ['left', 'down', 'right']) { g.input(c); tick(g); }
    if (g.state === 'playing') { g.input('up'); tick(g); g.advance(GRACE + 1e-6); }
    assert.equal(g.state, state);
  }
});

test('same seed, same game; obstacles never crowd and food never lands on anything', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const g = new Game(seed); assert.deepEqual(g.obstacles, new Game(seed).obstacles); assert.equal(g.obstacles.length, 12);
    assert.ok(!g.obstacles.includes(g.food) && !g.body.includes(g.food));
    assert.ok(distances(g.body[0], (id) => g.obstacles.includes(id)).filter((x) => x < Infinity).length === CELLS - 12);
  }
});

test('the autopilot plays a decent game on many planets, and the body never breaks', () => {
  let total = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const g = new Game(seed);
    for (let k = 0; k < 4000 && g.state === 'playing' && g.eaten < 60; k++) {
      const c = autopilot(g); if (c) g.input(c); tick(g);
      assert.equal(new Set(g.body).size, g.body.length);
      for (let i = 1; i < g.body.length; i++) assert.ok([0, 1, 2, 3].some((d) => next(g.body[i], d).id === g.body[i - 1]));
    }
    total += g.eaten;
  }
  assert.ok(total / 12 > 25, `average ${total / 12}`);
});
