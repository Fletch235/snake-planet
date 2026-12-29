// The rules of the game, with no three.js: classic grid Snake, except that the grid is wrapped round a ball.
//
// The planet is a cube blown up into a sphere: 6 faces of N x N cells. Every cell has exactly four neighbours,
// also across the seams, so the snake can turn left, right or go straight on anywhere and there are no poles.
// Directions on a face are 0 = +u, 1 = +v, 2 = -u, 3 = -v, counter-clockwise when seen from outside.

export const N = 8;
export const CELLS = 6 * N * N;

// [normal, u, v], right-handed (u x v = normal).
export const FACES = [
  [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

export const cellId = (f, i, j) => f * N * N + j * N + i;
export const cellAt = (id) => [Math.floor(id / (N * N)), id % N, Math.floor(id / N) % N];

// A point on the unit sphere from face coordinates in cells (0..N). The tangent keeps cells nearly equal in size.
export function facePoint(f, x, y) {
  const [n, u, v] = FACES[f];
  const a = Math.tan((x / N * 2 - 1) * Math.PI / 4), b = Math.tan((y / N * 2 - 1) * Math.PI / 4);
  return unit([0, 1, 2].map((k) => n[k] + u[k] * a + v[k] * b));
}
export const cellPoint = (id) => { const [f, i, j] = cellAt(id); return facePoint(f, i + 0.5, j + 0.5); };

function neighbour(id, d) {
  const [f, i, j] = cellAt(id);
  const x = i + [1, 0, -1, 0][d], y = j + [0, 1, 0, -1][d];
  if (x >= 0 && x < N && y >= 0 && y < N) return { id: cellId(f, x, y), dir: d };
  // Over the seam: the point on the shared edge lies on both faces. The way out of the old face is the new face's
  // normal, and the way on is straight away from the old face.
  const [n, u, v] = FACES[f], axis = d % 2 ? v : u, sign = d < 2 ? 1 : -1;
  const out = axis.map((c) => c * sign), g = FACES.findIndex(([m]) => dot(m, out) > 0.5);
  const along = d % 2 ? u : v, s = Math.tan(((d % 2 ? i : j) + 0.5) / N * Math.PI / 2 - Math.PI / 4);
  const p = [0, 1, 2].map((k) => n[k] + out[k] + along[k] * s);
  const at = (ax) => Math.min(N - 1, Math.max(0, Math.floor((Math.atan(dot(p, ax)) * 4 / Math.PI + 1) / 2 * N)));
  const away = n.map((c) => -c), [, gu, gv] = FACES[g];
  const dir = [gu, gv, gu.map((c) => -c), gv.map((c) => -c)].findIndex((ax) => dot(ax, away) > 0.5);
  return { id: cellId(g, at(gu), at(gv)), dir };
}
const NEXT = Array.from({ length: CELLS }, (_, id) => [0, 1, 2, 3].map((d) => neighbour(id, d)));
export const next = (id, d) => NEXT[id][((d % 4) + 4) % 4];

// Steps from a cell to every other one, going round whatever `blocked` says is in the way (Infinity = unreachable).
export function distances(from, blocked = () => false) {
  const dist = new Array(CELLS).fill(Infinity), queue = [from]; dist[from] = 0;
  for (let q = 0; q < queue.length; q++) for (const e of NEXT[queue[q]]) {
    if (dist[e.id] === Infinity && !blocked(e.id)) { dist[e.id] = dist[queue[q]] + 1; queue.push(e.id); }
  }
  return dist;
}

function mulberry32(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Screen directions, as turns counter-clockwise from "up".
export const SCREEN = { up: 0, left: 1, down: 2, right: 3 };
export const START_LENGTH = 4, APPLE = 10, STAR_EVERY = 5, STAR_LIFE = 45, GRACE = 0.12;
export const stepTime = (eaten) => Math.max(0.115, 0.235 * 0.977 ** eaten);

export class Game {
  constructor(seed = 1) {
    this.random = mulberry32(seed);
    this.state = 'playing'; this.cause = null;
    this.score = 0; this.eaten = 0; this.steps = 0;
    this.p = 0;                   // how far into the current step, 0..1: the head is between body[1] and body[0]
    this.queue = []; this.events = []; this.graced = false;
    // body[0] is the cell the head is moving into; ghost is the cell the tail is just leaving.
    this.heading = 1; this.up = 1;
    this.body = []; for (let k = 0; k < START_LENGTH; k++) this.body.push(cellId(0, N / 2, N / 2 - 1 - k));
    this.ghost = next(this.body.at(-1), 3).id; this.grew = false;
    this.obstacles = this.#plant(2);
    this.star = null;
    this.food = this.#place(3);
  }

  // Two obstacles on each face, never close to each other or to the start, so nothing can ever be walled in.
  #plant(perFace) {
    const list = [], start = distances(this.body[0]);
    for (let f = 0; f < 6; f++) for (let k = 0, tries = 0; k < perFace && tries < 400; tries++) {
      const id = f * N * N + Math.floor(this.random() * N * N);
      if (start[id] < 7) continue;
      const d = distances(id);
      if (list.some((o) => d[o] < 4)) continue;
      list.push(id); k++;
    }
    return list;
  }
  free(id) { return !this.body.includes(id) && !this.obstacles.includes(id) && id !== this.food && id !== this.star?.id; }
  #place(near, far = Infinity) {
    const d = distances(this.body[0]), open = [], any = [];
    for (let id = 0; id < CELLS; id++) if (this.free(id)) { any.push(id); if (d[id] >= near && d[id] <= far) open.push(id); }
    const from = open.length ? open : any;
    return from.length ? from[Math.floor(this.random() * from.length)] : null;
  }

  // Turn towards a side of the screen. Up to two turns wait in line, so a quick U-turn is not lost.
  input(cmd) {
    const turn = SCREEN[cmd];
    if (this.state !== 'playing' || turn === undefined || this.queue.length >= 2) return false;
    const now = this.queue.length ? this.queue.at(-1) : (this.heading - this.up + 4) % 4;
    if (turn === now || (turn + 2) % 4 === now) return false;
    this.queue.push(turn); return true;
  }

  blocked(id) {
    // The tail's last cell empties as the head arrives, so it is safe to follow.
    return this.obstacles.includes(id) ? 'obstacle' : this.body.indexOf(id) >= 0 && this.body.indexOf(id) < this.body.length - 1 ? 'self' : null;
  }

  #step() {
    let heading = this.heading;
    const turn = this.queue[0];
    if (turn !== undefined) { const d = (this.up + turn) % 4; if ((d + 2) % 4 !== heading) heading = d; }
    const to = next(this.body[0], heading), hit = this.blocked(to.id);
    if (hit) {
      // A last moment to turn away before the bump, as on the old phones.
      if (!this.graced) { this.graced = true; if (turn !== undefined) this.queue.shift(), this.heading = heading; return false; }
      this.heading = heading; this.state = 'over'; this.cause = hit; this.events.push('crash'); return false;
    }
    if (turn !== undefined) this.queue.shift();
    this.graced = false; this.steps++;
    this.up = (this.up + to.dir - heading + 4) % 4;      // "up" is carried over the seam with the snake
    this.heading = to.dir;
    this.body.unshift(to.id);
    this.grew = false;
    if (to.id === this.food) {
      this.grew = true; this.eaten++; this.score += APPLE; this.events.push('eat');
      this.food = this.#place(3);
      if (this.eaten % STAR_EVERY === 0 && !this.star) { const id = this.#place(4, 12); if (id != null) this.star = { id, left: STAR_LIFE }; }
      if (this.food == null) { this.state = 'over'; this.cause = 'won'; this.events.push('won'); }
    } else if (this.star && to.id === this.star.id) {
      this.score += this.starValue; this.star = null; this.events.push('star');
    } else if (this.star && --this.star.left <= 0) this.star = null;
    if (!this.grew) this.ghost = this.body.pop();
    return true;
  }
  get starValue() { return this.star ? 20 + 10 * Math.ceil(3 * this.star.left / STAR_LIFE) : 0; }

  // Move on by dt seconds.
  advance(dt) {
    let left = dt;
    while (left > 0 && this.state === 'playing') {
      const T = stepTime(this.eaten), need = (1 - this.p) * T;
      if (left < need) { this.p += left / T; return; }
      left -= need; this.p = 1;
      if (this.#step()) this.p = 0;
      else if (this.state === 'playing') this.p = 1 - GRACE / T;     // held back for the grace; the view clamps this
    }
  }
}

// Plays by itself, for the title screen and for tests: the shortest way to the food, or else the roomiest way out.
export function autopilot(game) {
  if (game.queue.length) return null;
  const head = game.body[0], wall = (id) => !!game.blocked(id);
  const goal = game.star?.id ?? game.food, d = goal == null ? [] : distances(goal, wall);
  let best = null, bestValue = -Infinity;
  for (const turn of [0, 1, 3]) {
    const e = next(head, game.heading + turn); if (wall(e.id)) continue;
    const room = distances(e.id, wall).filter((x) => x < Infinity).length;
    const value = (room > game.body.length ? 1e4 : room) - (d[e.id] < Infinity ? d[e.id] : 500) + (turn === 0 ? 0.5 : 0);
    if (value > bestValue) { bestValue = value; best = (game.heading + turn) % 4; }
  }
  return best == null ? null : Object.keys(SCREEN)[(best - game.up + 4) % 4];
}
