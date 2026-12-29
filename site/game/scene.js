// "A clay snake circles a little patchwork planet, seen from straight above, under a night sky of rolled clay swirls."
// The rules live in logic.js; this file only draws them. index.html sends turns to live.press() and reads live.game.
//
// The camera never moves during play: the planet is rolled under it so the snake's head stays on top, and the sky
// turns more slowly behind. "Up" on the screen stays lined up with the grid, so the arrow keys always mean the same.

import { Game, N, CELLS, FACES, autopilot, cellAt, cellPoint, facePoint, next, stepTime } from './logic.js';

export const meta = {
  size: [1280, 720], fps: 30, seconds: 12, loop: false, still: 0,
  // key colour, intensity, direction, sky fill, ground fill, intensity, rim colour, intensity, exposure
  light: [0xfff0da, 2.7, [-2.4, 4.4, -1.7], 0xe6ecff, 0x8d78b8, 1.25, 0xbfcaff, 0.9, 1.0],
  set: { backdrop: 0x1b1740, size: 12, sweep: false, shadowSize: 4.4 },
  lens: { focus: 0.5, band: 0.36, blur: 1.6, vignette: 0.22, grain: 0.025 },
};

const R = 3, BODY = 0.185, RINGS = 6, SIDES = 14;       // planet radius, snake radius, rings per cell, sides per ring
const TAU = Math.PI * 2;

export function build({ THREE, kit, scene, camera, set, aspect, meta: m, headless }) {
  const { sd, op, piece, clay, bead, eye } = kit;
  const V = (a) => new THREE.Vector3(...a), UP = new THREE.Vector3(0, 1, 0);
  const smooth = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp;
  const hash = (i, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const still = !!m.calm;                                // reduced motion: the sky holds still and the title does not bob
  set.backdrop.visible = false;
  scene.background = new THREE.Color(0x1b1740);

  const world = new THREE.Group(), sky = new THREE.Group();   // the planet and all that is on it; everything far behind
  scene.add(world, sky);

  // ------------------------------------------------------------------------------------------------ the planet
  // One colour of clay per face of the grid, melting into the next: they tell the player where on the planet they are.
  const LAND = [0x8cc063, 0xa99bd6, 0x74bfa6, 0xe3a5b8, 0x7fb4d8, 0xe9eef2].map((c) => new THREE.Color(c));
  const n3 = kit.noise3;
  const landColor = (d, out) => {
    let total = 0; out.setRGB(0, 0, 0);
    FACES.forEach(([n], f) => {
      const w = Math.max(0, d[0] * n[0] + d[1] * n[1] + d[2] * n[2] + 0.13 * n3(d[0] * 3.2, d[1] * 3.2, d[2] * 3.2, 11 + f)) ** 14;
      total += w; out.r += LAND[f].r * w; out.g += LAND[f].g * w; out.b += LAND[f].b * w;
    });
    return out.multiplyScalar(1 / total);
  };
  const planetGeometry = () => {
    const S = 10, K = N * S + 1, pos = [], col = [], idx = [], c = new THREE.Color();
    for (let f = 0; f < 6; f++) {
      const base = pos.length / 3;
      for (let b = 0; b < K; b++) for (let a = 0; a < K; a++) {
        const x = a / S, y = b / S, d = facePoint(f, x, y);
        // Each cell is a little pressed tile, with a groove between it and the next.
        const e = Math.min(x % 1, 1 - x % 1, y % 1, 1 - y % 1), groove = 1 - smooth(e, 0, 0.16);
        const r = R - 0.028 * groove + 0.016 * n3(d[0] * 9, d[1] * 9, d[2] * 9, 5) + 0.02 * n3(d[0] * 3, d[1] * 3, d[2] * 3, 6);
        pos.push(d[0] * r, d[1] * r, d[2] * r);
        const check = (Math.floor(Math.min(x, N - 0.01)) + Math.floor(Math.min(y, N - 0.01))) % 2 ? 0.86 : 1.04;
        landColor(d, c).multiplyScalar(groove > 0.9 ? 0.72 : check);
        col.push(c.r, c.g, c.b);
      }
      for (let b = 0; b < K - 1; b++) for (let a = 0; a < K - 1; a++) { const i = base + b * K + a; idx.push(i, i + 1, i + K, i + 1, i + K + 1, i + K); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    // The faces share their edge points but not their vertices: give both sides the same normal, so no seam shows.
    const nr = g.attributes.normal, sums = new Map(), key = (i) => [0, 1, 2].map((k) => Math.round(pos[i * 3 + k] * 1e4)).join();
    const edge = []; for (let i = 0; i < pos.length / 3; i++) { const q = i % (K * K), a = q % K, b = Math.floor(q / K); if (!a || !b || a === K - 1 || b === K - 1) edge.push(i); }
    for (const i of edge) { const k = key(i), s = sums.get(k) ?? new THREE.Vector3(); s.add(new THREE.Vector3().fromBufferAttribute(nr, i)); sums.set(k, s); }
    for (const i of edge) { const s = sums.get(key(i)).clone().normalize(); nr.setXYZ(i, s.x, s.y, s.z); }
    return g;
  };
  const planet = new THREE.Mesh(planetGeometry(), clay(0xffffff, { scale: 3, detail: 1.2, prints: 0.4, shine: 0.2, tint: 0.4, boil: 0.003, vertexColors: true }));
  planet.castShadow = planet.receiveShadow = true;
  world.add(planet);

  // Stand something on the ground at a direction from the planet's middle.
  const stand = (o, dir, turn = 0, lift = 0) => {
    const d = Array.isArray(dir) ? V(dir) : dir;
    o.position.copy(d).multiplyScalar(R + lift);
    o.quaternion.setFromUnitVectors(UP, d).multiply(new THREE.Quaternion().setFromAxisAngle(UP, turn));
    return o;
  };

  // Things to steer round, one kind for each face's land. Sculpted once, cloned for every new game.
  const group = (...o) => { const g = new THREE.Group(); g.add(...o); return g; };
  const trunk = (h, c = 0x8a5a3c, seed = 1) => piece(sd.capsule([0, -0.05, 0], [0.01, h, 0], 0.062, 0.045), [-0.1, -0.12, -0.1, 0.12, h + 0.08, 0.1], c, { seed, dents: 0, detail: 80 });
  const roundTree = (c, seed) => group(trunk(0.24, 0x8a5a3c, seed), piece(op.blend(0.06, sd.sphere(0, 0.42, 0, 0.2), sd.sphere(0.13, 0.35, 0.05, 0.13), sd.sphere(-0.12, 0.36, 0.07, 0.13), sd.sphere(0, 0.36, -0.13, 0.13)), [-0.34, 0.14, -0.34, 0.34, 0.7, 0.34], c, { seed, dents: 3, detail: 60, floor: null }));
  const pine = () => {
    const tier = (y, r, h) => sd.cone(0, y, 0, r, 0.03, h, 0.035);
    const f = op.union(tier(0.14, 0.27, 0.25), tier(0.3, 0.21, 0.23), tier(0.46, 0.15, 0.24));
    return group(trunk(0.2, 0x7a5038, 5), piece(f, [-0.33, 0.08, -0.33, 0.33, 0.78, 0.33], 0, { seed: 6, dents: 1, detail: 64, floor: null, paint: (x, y, z, n) => (n.y > 0.45 + 0.2 * n3(x * 14, y * 14, z * 14, 3) ? 0xf6fafd : 0x3f7f69) }));
  };
  const mushroom = () => {
    const cap = op.intersect(sd.ellipsoid(0, 0.26, 0, 0.27, 0.2, 0.27), sd.box(0, 0.46, 0, 0.5, 0.21, 0.5, 0.03));
    const spots = op.union(...[[0, 1, 0.075], [0.6, 0.72, 0.06], [-0.55, 0.75, 0.065], [0.1, 0.7, 0.055, 0.62], [-0.1, 0.72, 0.06, -0.62]].map(([x, y, r, z = 0]) => sd.sphere(x * 0.27, 0.26 + y * 0.2, z * 0.27, r)));
    return group(trunk(0.26, 0xf3e6d2, 8), piece(cap, [-0.34, 0.2, -0.34, 0.34, 0.52, 0.34], 0x6d4fb0, { seed: 9, dents: 1, detail: 64, floor: null }),
      piece(op.skin(cap, spots, 0.022, 0.015), [-0.34, 0.24, -0.34, 0.34, 0.53, 0.34], 0xfbf1de, { seed: 9, lumps: 0.5, dents: 0, detail: 80, floor: null }));
  };
  const rock = () => piece(op.blend(0.05, sd.ellipsoid(0, 0.12, 0, 0.23, 0.2, 0.2), sd.ellipsoid(0.13, 0.08, 0.1, 0.13, 0.12, 0.13), sd.ellipsoid(-0.05, 0.26, -0.03, 0.13, 0.13, 0.12)), [-0.32, -0.08, -0.3, 0.32, 0.46, 0.3], 0x7d7a88, { seed: 12, flats: 12, dents: 3, detail: 60 });
  const crystal = () => {
    const spike = (x, z, h, r, lean) => op.move(op.rotateZ(sd.cone(0, -0.05, 0, r * 1.25, 0.05, h * 0.85, 0.03), lean), x, 0, z);
    return piece(op.union(spike(0, 0, 0.62, 0.12, 0.05), spike(0.13, 0.05, 0.42, 0.095, -0.35), spike(-0.13, 0.03, 0.46, 0.1, 0.32), spike(0.02, -0.13, 0.36, 0.09, 0.02), spike(0.02, 0.15, 0.3, 0.08, -0.05)), [-0.38, -0.08, -0.3, 0.42, 0.64, 0.3], 0x5ad0e6, { seed: 14, flats: 10, dents: 0, detail: 72, material: { shine: 0.9 } });
  };
  const KIND = [roundTree(0x4f8f3e, 2), mushroom(), rock(), roundTree(0xd2628a, 4), crystal(), pine()];
  KIND.forEach((o) => o.scale.setScalar(1.08));

  // Small things in the corners between cells, never in the way: tufts, pebbles, flowers.
  const instanced = (geo, mat, places) => {
    const im = new THREE.InstancedMesh(geo, mat, places.length), o = new THREE.Object3D();
    places.forEach((p, i) => { p.put(o); o.updateMatrix(); im.setMatrixAt(i, o.matrix); if (p.color) im.setColorAt(i, p.color); });
    im.frustumCulled = false; return im;
  };
  {
    const corners = [[], [], []];
    for (let f = 0; f < 6; f++) for (let a = 1; a < N; a++) for (let b = 1; b < N; b++) {
      const i = f * 100 + a * 10 + b; if (hash(i) > 0.62) continue;
      const kind = hash(i, 1) < 0.45 ? 0 : hash(i, 1) < 0.7 ? 1 : 2, d = facePoint(f, a, b), c = landColor(d, new THREE.Color());
      const color = kind === 0 ? c.lerp(new THREE.Color(0x4f9a3c), 0.55).multiplyScalar(1.15) : kind === 1 ? c.lerp(new THREE.Color(0xb8aeb0), 0.6) : new THREE.Color([0xfff4e2, 0xffd76a, 0xff9fae][Math.floor(hash(i, 4) * 3)]);
      corners[kind].push({ color, put: (o) => { stand(o, d, hash(i, 2) * TAU, -0.035); o.scale.setScalar(0.8 + hash(i, 3) * 0.4); } });
    }
    const opts = { lumps: 0.3, dents: 0, detail: 130 };
    const tuft = piece(op.union(...[0, 1, 2, 3, 4].map((k) => sd.drop(Math.cos(k * 1.26) * 0.035, 0, Math.sin(k * 1.26) * 0.035, 0.024, 0.004, 0.1 + (k % 2) * 0.04))), [-0.08, -0.03, -0.08, 0.08, 0.17, 0.08], 0xffffff, { seed: 21, ...opts });
    const pebble = piece(op.union(sd.ellipsoid(0, 0.03, 0, 0.055, 0.035, 0.045), sd.ellipsoid(0.065, 0.02, 0.03, 0.03, 0.022, 0.028)), [-0.08, -0.02, -0.08, 0.12, 0.09, 0.08], 0xffffff, { seed: 22, ...opts });
    const flower = piece(op.union(...[0, 1, 2, 3, 4].map((j) => sd.ellipsoid(Math.cos(j * 1.257) * 0.042, 0.05, Math.sin(j * 1.257) * 0.042, 0.032, 0.014, 0.032))), [-0.1, 0.02, -0.1, 0.1, 0.09, 0.1], 0xffffff, { seed: 23, ...opts, floor: null });
    [tuft, pebble, flower].forEach((p, k) => { const im = instanced(p.geometry, p.material, corners[k]); im.receiveShadow = true; im.castShadow = k < 1; world.add(im); });
    const hearts = instanced(new THREE.SphereGeometry(0.022, 10, 8), clay(0xffffff, { detail: 0.3 }), corners[2].map((p) => ({ color: new THREE.Color(0xf0a63a), put: (o) => { p.put(o); o.position.multiplyScalar(1 + 0.058 / R); } })));
    world.add(hearts);
  }

  // --------------------------------------------------------------------------------------------- food and star
  const apple = group(
    piece(op.carve(0.05, op.blend(0.06, sd.sphere(-0.05, 0.17, 0, 0.155), sd.sphere(0.05, 0.17, 0, 0.155), sd.sphere(0, 0.17, 0.05, 0.155), sd.sphere(0, 0.17, -0.05, 0.155)), sd.sphere(0, 0.375, 0, 0.055)), [-0.27, -0.04, -0.27, 0.27, 0.42, 0.27], 0xdb2f2f, { seed: 31, dents: 1, detail: 70, material: { shine: 0.9 } }),
    piece(sd.coil([[0, 0.28, 0], [0.01, 0.37, 0], [0.05, 0.44, 0.01]], 0.022, 0.028), [-0.05, 0.22, -0.05, 0.11, 0.5, 0.06], 0x6b4228, { seed: 32, dents: 0, detail: 120, floor: null }),
    piece(op.move(op.rotateZ(sd.ellipsoid(0.1, 0, 0, 0.11, 0.02, 0.06), 0.35), 0.03, 0.36, 0), [-0.04, 0.3, -0.09, 0.28, 0.48, 0.09], 0x67b543, { seed: 33, lumps: 0.4, dents: 0, detail: 110, floor: null }));
  world.add(apple);
  const starShape = (r, h) => op.blend(r * 0.12, sd.ellipsoid(0, 0, 0, r * 0.5, h, r * 0.5), ...[0, 1, 2, 3, 4].map((k) => { const a = k / 5 * TAU; return sd.capsule([Math.cos(a) * r * 0.3, 0, Math.sin(a) * r * 0.3], [Math.cos(a) * r * 0.86, 0, Math.sin(a) * r * 0.86], h * 0.95, h * 0.5); }));
  const starPiece = piece(starShape(0.27, 0.105), [-0.33, -0.15, -0.33, 0.33, 0.15, 0.33], 0xffc93c, { seed: 34, dents: 1, detail: 72, floor: null, material: { shine: 0.9 } });
  const bonus = starPiece.clone(); world.add(bonus);

  // A pointer at the snake's side, for when the apple is over the horizon.
  const arrow = piece(op.blend(0.03, sd.capsule([0, 0, 0.17], [0, 0, -0.12], 0.045), sd.capsule([0, 0, -0.17], [0.12, 0, -0.03], 0.045), sd.capsule([0, 0, -0.17], [-0.12, 0, -0.03], 0.045)), [-0.2, -0.08, -0.25, 0.2, 0.08, 0.25], 0xf04438, { seed: 35, lumps: 0.4, dents: 0, detail: 90, floor: null });
  arrow.castShadow = false; scene.add(arrow);

  // ------------------------------------------------------------------------------------------------- the snake
  // The body is one rolled coil, bent afresh every frame along the cells it lies on. `rest` is where each point was
  // before it was bent, so finger marks stay on the clay as it slithers.
  const MAX = CELLS * RINGS + 2, verts = MAX * (SIDES + 1);
  const bodyGeo = new THREE.BufferGeometry(), attr = {};
  for (const name of ['position', 'normal', 'color', 'rest']) { attr[name] = new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage); bodyGeo.setAttribute(name, attr[name]); }
  {
    const idx = [], W = SIDES + 1;
    for (let r = 0; r < MAX - 1; r++) for (let s = 0; s < SIDES; s++) { const i = r * W + s; idx.push(i, i + 1, i + W, i + 1, i + W + 1, i + W); }
    bodyGeo.setIndex(idx);
  }
  const body = new THREE.Mesh(bodyGeo, clay(0xffffff, { rest: true, vertexColors: true, scale: 5, detail: 1.1, prints: 0.5, shine: 0.5, boil: 0.003 }));
  body.frustumCulled = false; body.castShadow = body.receiveShadow = true; world.add(body);
  const YOLK = new THREE.Color(0xf6b52c), BAND = new THREE.Color(0xe2582f);

  // The head: seen from above, so the eyes sit high and wide. Faces -z, origin on the ground.
  const head = new THREE.Group(), face = new THREE.Group(); head.add(face); world.add(head);
  const skull = op.blend(0.08, sd.ellipsoid(0, 0.2, 0.02, 0.235, 0.17, 0.25), sd.ellipsoid(0, 0.17, -0.2, 0.18, 0.125, 0.17));
  const smile = sd.coil([[-0.2, 0.19, -0.16], [-0.13, 0.15, -0.31], [0, 0.135, -0.37], [0.13, 0.15, -0.31], [0.2, 0.19, -0.16]], 0.016);
  const nostrils = op.union(sd.sphere(-0.055, 0.265, -0.32, 0.02), sd.sphere(0.055, 0.265, -0.32, 0.02));
  face.add(piece(op.carve(0.015, op.carve(0.02, skull, smile), nostrils), [-0.32, -0.03, -0.44, 0.32, 0.46, 0.34], 0xf6b52c, { seed: 41, lumps: 0.6, dents: 1, detail: 80, material: { shine: 0.5 } }),
    piece(op.skin(skull, op.union(sd.sphere(-0.2, 0.2, -0.17, 0.055), sd.sphere(0.2, 0.2, -0.17, 0.055)), 0.014, 0.012), [-0.32, 0.1, -0.28, 0.32, 0.3, -0.06], 0xf58a6c, { seed: 41, lumps: 0.6, dents: 0, detail: 100, floor: null }));
  const eyes = [-1, 1].map((s) => {
    const e = eye(0.098, { pupilSize: 0.6 }); e.position.set(s * 0.14, 0.325, -0.06);
    e.lookAt(s * 0.24, 0.9, -0.72); face.add(e); return e;            // up and forwards, so they are seen from above
  });
  const tongue = piece(op.union(sd.capsule([0, 0, 0], [0, 0, -0.15], 0.022), sd.capsule([0, 0, -0.15], [0.05, 0, -0.22], 0.018), sd.capsule([0, 0, -0.15], [-0.05, 0, -0.22], 0.018)), [-0.1, -0.04, -0.27, 0.1, 0.04, 0.05], 0xd43d5e, { seed: 43, lumps: 0.2, dents: 0, detail: 130, floor: null });
  tongue.position.set(0, 0.14, -0.33); face.add(tongue);
  const dizzy = new THREE.Group(); head.add(dizzy);
  for (let k = 0; k < 4; k++) { const s = starPiece.clone(); s.scale.setScalar(0.4); s.position.set(Math.cos(k / 4 * TAU) * 0.36, 0, Math.sin(k / 4 * TAU) * 0.36); dizzy.add(s); }

  // Crumbs that fly when something is eaten.
  const crumbGeo = piece(sd.sphere(0, 0, 0, 0.05), [-0.07, -0.07, -0.07, 0.07, 0.07, 0.07], 0xffffff, { seed: 45, dents: 1, detail: 110, floor: null }).geometry;
  const crumbMat = { eat: clay(0xe2453a), star: clay(0xffc93c), crash: clay(0xf6b52c) };
  const crumbs = Array.from({ length: 9 }, () => { const c = new THREE.Mesh(crumbGeo, crumbMat.eat); c.visible = false; c.castShadow = true; world.add(c); return c; });
  let burst = { at: -9, pos: new THREE.Vector3(0, R, 0) };

  // --------------------------------------------------------------------------------------------------- the sky
  // Far behind the planet: a dome of clay rolled into swirls, each wound round a star. The swirls are drawn in the
  // shader, on top of the kit's own clay, so they stay crisp and take the light like pressed coils.
  const fib = (i, n, twist = 0) => { const y = 1 - (i + 0.5) * 2 / n, r = Math.sqrt(1 - y * y), a = i * 2.39996 + twist; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); };
  const SWIRLS = 18, swirls = Array.from({ length: SWIRLS }, (_, i) => { const v = fib(i, SWIRLS, 0.4); v.x += (hash(i, 5) - 0.5) * 0.3; v.z += (hash(i, 6) - 0.5) * 0.3; v.normalize(); return new THREE.Vector4(v.x, v.y, v.z, (0.26 + hash(i, 7) * 0.2) * (i % 2 ? 1 : -1)); });
  const DOME = 40;
  const domeMat = clay(0xffffff, { scale: 0.9, detail: 5, prints: 0.2, shine: 0.05, tint: 0.35, wax: 0.4, boil: 0, side: THREE.BackSide });
  const clayCompile = domeMat.onBeforeCompile, clayKey = domeMat.customProgramCacheKey();
  domeMat.customProgramCacheKey = () => clayKey + 'sky';
  domeMat.onBeforeCompile = (s) => {
    clayCompile(s);
    s.uniforms.uSwirl = { value: swirls };
    s.fragmentShader = s.fragmentShader.replace('void main() {', /* glsl */`
      uniform vec4 uSwirl[${SWIRLS}];
      vec3 skyColour; float skyHeight;
      void paintSky(vec3 p) {
        vec3 d = normalize(p);
        // Each swirl owns the sky nearest to it (measured in its own size); past its rim, long rolls wander on.
        float near = 1.32, second = 1.32, closest = 9.0, turn = 0.0, size = 1.0, glow = 0.0;
        for (int i = 0; i < ${SWIRLS}; i++) {
          vec3 c = uSwirl[i].xyz; float sz = abs(uSwirl[i].w), r = distance(d, c) / sz;
          closest = min(closest, r);
          if (r >= near) { second = min(second, r); continue; }
          vec3 a = normalize(cross(c, vec3(0.31, 0.9, 0.29))), b = cross(c, a);
          second = near; near = r; size = sz; turn = atan(dot(d, b), dot(d, a)) * sign(uSwirl[i].w);
        }
        bool wound = near < 1.319;
        float rim = wound ? smoothstep(0.006, 0.07, second - near) : smoothstep(0.006, 0.07, closest - 1.32);   // the crease where two meet
        float wobble = clayNoise(d * 6.0) * 0.9;
        float phase = wound ? near * size * 88.0 - turn * 2.0 + wobble
                            : (d.y * 1.3 + d.x * 0.8 - d.z * 0.5) * 26.0 + clayNoise(d * 2.4 + 3.0) * 5.0 + wobble;
        glow = wound ? 1.0 - smoothstep(0.0, 0.95, near) : 0.0;
        float roll = (0.5 + 0.5 * cos(phase)) * rim;                        // 1 along the top of a roll, 0 in the crease
        // Two strands are wound together, so they swap every roll: that has no seam where the angle wraps round.
        float strand = step(0.5, fract((floor(phase / 6.28318 + 0.5)) * 0.5 + 0.25));
        float pick = mix(0.2, 0.6, strand) + 0.35 * strand * smoothstep(-0.1, 0.1, clayNoise(d * 3.1 + 50.0));
        float region = clayNoise(d * 1.6 + 20.0);
        vec3 deep = mix(vec3(0.020, 0.016, 0.085), vec3(0.014, 0.040, 0.110), smoothstep(-0.3, 0.4, region));
        vec3 mid = mix(vec3(0.050, 0.036, 0.200), vec3(0.018, 0.105, 0.200), smoothstep(-0.2, 0.5, region));
        vec3 bright = mix(vec3(0.170, 0.070, 0.300), vec3(0.050, 0.230, 0.300), smoothstep(-0.4, 0.3, region));
        skyColour = pick < 0.45 ? deep : mix(mid, bright, smoothstep(0.6, 0.95, pick));
        skyColour = mix(skyColour, mix(vec3(0.62, 0.30, 0.20), vec3(0.95, 0.62, 0.22), glow), glow * glow * (0.3 + 0.7 * strand));
        skyColour *= 0.45 + 0.55 * smoothstep(0.0, 0.45, roll);
        skyHeight = sqrt(roll) * 0.42;
      }
      void main() {`)
      .replace('clayH = clayHeight(vClayPos);', 'clayH = clayHeight(vClayPos); paintSky(vClayPos); clayH += skyHeight; diffuseColor.rgb *= skyColour;');
  };
  sky.add(new THREE.Mesh(new THREE.SphereGeometry(DOME, 64, 48), domeMat));

  const far = (o, dir, dist, scale) => { o.position.copy(dir).multiplyScalar(dist); o.scale.setScalar(scale); o.traverse((c) => { c.castShadow = c.receiveShadow = false; }); sky.add(o); return o; };
  const lookIn = (o) => { o.quaternion.setFromUnitVectors(UP, o.position.clone().normalize().negate()); return o; };  // turn its top towards the middle
  const spin = [];                                       // sky things that turn by themselves
  swirls.forEach((s, i) => { const o = lookIn(far(new THREE.Mesh(starPiece.geometry, clay([0xffd257, 0xfff0c4, 0xffb45a][i % 3], { vertexColors: true, shine: 0.7 })), V([s.x, s.y, s.z]), 36, 3.4 + hash(i, 9) * 2)); spin.push([o, i % 2 ? 0.12 : -0.1]); });
  // Small stars: pinched pellets of clay, all in one draw.
  {
    const places = Array.from({ length: 420 }, (_, i) => ({ color: new THREE.Color([0xfff3d0, 0xffd98a, 0xbfd4ff, 0xffb9a8][Math.floor(hash(i, 12) * 4)]), put: (o) => {
      const d = fib(i, 420).add(new THREE.Vector3(hash(i, 13) - 0.5, hash(i, 14) - 0.5, hash(i, 15) - 0.5).multiplyScalar(0.12)).normalize();
      o.position.copy(d).multiplyScalar(30 + hash(i, 16) * 7); o.quaternion.setFromUnitVectors(UP, d.clone().negate()).multiply(new THREE.Quaternion().setFromAxisAngle(UP, hash(i, 18) * 6));
      o.scale.setScalar(i % 5 ? 0.16 + hash(i, 17) * 0.18 : 1.5 + hash(i, 17)); } }));
    const mat = () => clay(0xffffff, { shine: 0.6, boil: 0.01 });
    sky.add(instanced(new THREE.IcosahedronGeometry(1, 2), mat(), places.filter((_, i) => i % 5)), instanced(starPiece.geometry, mat(), places.filter((_, i) => i % 5 === 0)));
  }
  // The big neighbours. Plain balls under the clay material, with colour painted on: they are far off and soft.
  const ball = (paint, bump = 0) => {
    const g = new THREE.SphereGeometry(1, 64, 48), p = g.attributes.position, v = new THREE.Vector3();
    const at = (i) => v.fromBufferAttribute(p, i);
    for (let i = 0; i < p.count; i++) { at(i); v.multiplyScalar(1 + 0.025 * n3(v.x * 2, v.y * 2, v.z * 2, 8) + (bump ? bump(v) : 0)); p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals(); kit.paintGeometry(g, paint);
    return new THREE.Mesh(g, clay(0xffffff, { vertexColors: true, scale: 3, detail: 1.5, boil: 0.006 }));
  };
  const bands = (list, k = 5, wob = 0.5) => { const c = list.map((x) => new THREE.Color(x)); return (x, y, z) => c[((Math.floor(y * k + wob * n3(x * 2, y * 2, z * 2, 4)) % c.length) + c.length) % c.length]; };
  const craters = Array.from({ length: 16 }, (_, i) => [fib(i, 16, 1), 0.14 + hash(i, 20) * 0.18]);
  const pit = (v) => { let h = 0; for (const [c, r] of craters) { const d = v.distanceTo(c) / r; if (d < 1.3) h += d < 0.8 ? -0.05 : 0.03 * (1 - Math.abs(d - 1) / 0.3); } return h; };
  const pv = new THREE.Vector3();
  const moonPaint = (a, b) => (x, y, z) => (craters.some(([c, r]) => pv.set(x, y, z).distanceTo(c) < r * 0.85) ? b : a);
  const ring = (r, t, c) => new THREE.Mesh(new THREE.TorusGeometry(r, t, 10, 80).rotateX(Math.PI / 2).scale(1, 0.4, 1), clay(c, { scale: 2, detail: 1.4 }));
  const ringed = (paint, c1, c2) => group(ball(paint), ring(1.5, 0.13, c1), ring(1.82, 0.1, c2));
  const comet = (c) => {
    const tail = [0, 1, 2].map((k) => piece(sd.coil([[0, 0, 0], [1.1, (k - 1) * 0.25, 0.1], [2.1, (k - 1) * 0.62, 0], [3 - (k !== 1) * 0.5, (k - 1) * 0.75, 0]], 0.26, 0.04), [-0.35, -1.1, -0.4, 3.2, 1.1, 0.5], [0xffe2a0, c, 0xf28a5b][k], { seed: 50 + k, dents: 1, detail: 16, floor: null }));
    return group(new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 4), clay(0xfff2cf, { scale: 3 })), ...tail);
  };
  const NEIGHBOURS = [
    () => ringed(bands([0xe98a5b, 0xf3b27a, 0xd86f56]), 0xf5d9a0, 0xc98bb0), () => ball(moonPaint(0xd9d3e4, 0xaaa2c2), pit), () => comet(0x8fd0e8),
    () => ball(bands([0x4fb3a5, 0x83d0b8, 0x3b8f97, 0xd8ecc8])), () => ringed(bands([0x8d6fd0, 0xb59be6, 0x7457b8]), 0xf0a0b4, 0xffd98a), () => ball(moonPaint(0xf0a08a, 0xc96f66), pit),
    () => comet(0xf7a6c0), () => ball(bands([0xf2c14e, 0xf7dc8b, 0xe59a3c], 6, 1.2)),
  ];
  const models = NEIGHBOURS.map((f) => f());
  for (let i = 0; i < 24; i++) {
    const k = i % models.length, isComet = k === 2 || k === 6, d = fib(i, 24, 1.1);
    const o = far(models[k].clone(), d, 23 + hash(i, 30) * 5, isComet ? 1 + hash(i, 31) * 0.4 : 0.9 + hash(i, 31) * 1.1);
    lookIn(o); o.rotateY(hash(i, 32) * TAU); if (isComet) o.rotateX(-Math.PI / 2); else { o.rotateX(0.5 + hash(i, 33) * 0.7); spin.push([o, 0.15 + hash(i, 34) * 0.2]); }
  }

  // Two companions that circle the planet's rim, never over the ground being played on.
  const moon = new THREE.Group(); {
    moon.add(ball(moonPaint(0xf4e3b5, 0xdcc48c), pit));
    for (const s of [-1, 1]) moon.add(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 8, 20, Math.PI).rotateX(Math.PI / 2).translate(s * 0.34, 0.95, -0.08), clay(0x5a4636)));
    moon.add(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 8, 20, Math.PI).rotateX(Math.PI / 2).translate(0, 0.97, 0.18), clay(0x5a4636)));
    moon.scale.setScalar(0.5); scene.add(moon);
  }
  const rocket = new THREE.Group(); {                     // flies along -z
    const hull = op.rotateX(op.blend(0.04, sd.ellipsoid(0, 0, 0, 0.2, 0.46, 0.2), sd.cylinder(0, -0.28, 0, 0.13, 0.1, 0.03)), -Math.PI / 2);
    rocket.add(piece(hull, [-0.27, -0.27, -0.56, 0.27, 0.27, 0.48], 0, { seed: 61, detail: 60, dents: 1, floor: null, paint: (x, y, z) => (z < -0.22 ? 0xe2453a : 0xf5ecdc) }),
      piece(op.union(...[0, 1, 2].map((k) => op.rotateZ(sd.capsule([0, 0.13, 0.2], [0, 0.32, 0.46], 0.075, 0.045), k / 3 * TAU))), [-0.45, -0.35, 0.05, 0.45, 0.45, 0.56], 0xe2453a, { seed: 62, dents: 0, detail: 60, floor: null }));
    const port = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 14), bead(0x5fb8e6)); port.position.set(0, 0.155, -0.06); port.scale.y = 0.6; rocket.add(port);
    const flameGeo = kit.sculpt(sd.drop(0, 0, 0, 0.1, 0.012, 0.34), [-0.14, -0.14, -0.14, 0.14, 0.38, 0.14], { detail: 50, ao: 0 });
    kit.paintGeometry(flameGeo, (x, y) => new THREE.Color(0xfff0a0).lerp(new THREE.Color(0xff7a28), clamp(y / 0.3, 0, 1)));
    const flame = new THREE.Mesh(flameGeo.rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })); flame.position.z = 0.42;
    rocket.add(flame); rocket.userData.flame = flame; rocket.scale.setScalar(0.85); scene.add(rocket);
  }
  for (const o of [moon, rocket]) o.traverse((c) => { c.castShadow = false; });

  // ------------------------------------------------------------------------------------------- the title in clay
  const title = kit.text('SNAKE\nPLANET', [0xf6b52c, 0xe2582f, 0x8cc063, 0x7fb4d8, 0xe3a5b8], { style: 'puffy', size: 1, weight: 0.13 });
  title.traverse((o) => { o.castShadow = false; });
  const titleBox = new THREE.Box3().setFromObject(title), letters = [...title.children].map((o) => ({ o, y: o.position.y }));
  scene.add(title);

  // -------------------------------------------------------------------------------------------- game and camera
  let game, obstacles = [], mode = 'title', view = 0;    // view: 0 on the title, 1 in play
  const world2 = new THREE.Quaternion(), prev = new THREE.Quaternion(), dq = new THREE.Quaternion(), mat4 = new THREE.Matrix4();
  const faceQ = new THREE.Quaternion(), wantQ = new THREE.Quaternion();
  let bulges = [], lastT = 0, foodAt = 0, starAt = 0, fresh = true, aspectNow = aspect, wasFood = null, wasStar = null, deadAt = 0;
  const heard = [];

  const start = (seed) => {
    game = new Game(seed); for (const o of obstacles) world.remove(o);
    obstacles = game.obstacles.map((id, k) => { const o = stand(KIND[cellAt(id)[0]].clone(), cellPoint(id), hash(id, k) * TAU, -0.02); world.add(o); return o; });
    bulges = []; fresh = true; wasFood = wasStar = null; burst.at = -9; heard.length = 0;
  };

  const place = (a) => {
    aspectNow = a;
    const k = kit.ease.inOut(view), tall = a < 1, L = THREE.MathUtils.lerp;
    // On the title the planet sinks below the lettering; in play the view is from (almost) straight above.
    kit.frame(camera, a, { target: [0, L(0, 0.6, k), L(tall ? -2 : -2.3, 0, k)], dir: [0, 1, L(0.55, 0.16, k)], width: tall ? L(6.6, 6.1, k) : 7.4, height: L(7.6, 6.9, k), fov: 34, tallFov: 44 });
    camera.updateMatrixWorld();
    const d = 9, h = d * Math.tan(camera.fov * Math.PI / 360), w = h * a, tw = titleBox.max.x - titleBox.min.x, th = titleBox.max.y - titleBox.min.y;
    const s = Math.min(1.7 * w / tw, (tall ? 0.6 : 0.78) * h / th);
    title.scale.setScalar(s); title.quaternion.copy(camera.quaternion);
    title.position.set(-(titleBox.max.x + titleBox.min.x) / 2 * s, h * L(tall ? 0.6 : 0.5, 1.6, k) - (titleBox.max.y + titleBox.min.y) / 2 * s, -d).applyMatrix4(camera.matrixWorld);
    title.visible = view < 0.98;
  };

  // The snake's line: straight from cell to cell, with each corner rounded off once the head has gone past it (and
  // squared up again as the tail comes to it, so the end never jumps). u counts cells back from body[0].
  const pts = [], A = new THREE.Vector3(), B = new THREE.Vector3();
  let u0 = 0, u1 = 0;
  const along = (u, out) => {
    const last = pts.length - 1, k = Math.round(u), f = k > 0 && k < last ? Math.min(0.46, k - u0, u1 - k) : 0;
    if (f > 0.01 && Math.abs(u - k) < f) {
      const t = (u - k + f) / (2 * f);
      A.lerpVectors(pts[k], pts[k - 1], f); B.lerpVectors(pts[k], pts[k + 1], f);
      return out.copy(A).multiplyScalar((1 - t) * (1 - t)).addScaledVector(pts[k], 2 * t * (1 - t)).addScaledVector(B, t * t).normalize();
    }
    const i = clamp(Math.floor(u), 0, last - 1);
    return out.lerpVectors(pts[i], pts[i + 1], clamp(u - i, 0, 1)).normalize();
  };

  const c = new THREE.Vector3(), c2 = new THREE.Vector3(), tan = new THREE.Vector3(), side = new THREE.Vector3(), nrm = new THREE.Vector3(), tint = new THREE.Color();
  const bend = (t, over) => {
    const P = attr.position.array, Nn = attr.normal.array, C = attr.color.array, Q = attr.rest.array, len = u1 - u0;
    const rings = Math.min(MAX - 1, Math.ceil(len * RINGS)); let i = 0;
    for (let r = 0; r <= rings; r++) {
      const s = Math.min(len, r / RINGS), u = u0 + s;
      along(u, c); along(Math.max(u0, u - 0.08), tan); along(Math.min(u1, u + 0.08), c2); tan.sub(c2).normalize();
      side.crossVectors(tan, c).normalize();
      const left = len - s;
      let rad = BODY * (0.1 + 0.9 * Math.pow(clamp(left / 2.2, 0, 1), 0.62)) * (1 + 0.05 * n3(s * 2.3, 0, 0, 7));
      for (const b of bulges) rad += 0.085 * Math.exp(-((s - b) ** 2) / 0.12);
      if (over) rad *= 1 + 0.12 * Math.sin(s * 5 - over * 16) * Math.max(0, 1 - over);
      const band = smooth(Math.abs((s % 1.4) - 0.7), 0.4, 0.52), wag = r === rings ? 0 : 1;
      const x0 = c.x * R, y0 = c.y * R, z0 = c.z * R, lift = rad * 0.78;
      for (let k = 0; k <= SIDES; k++, i += 3) {
        const a = k / SIDES * TAU, ca = Math.cos(a), sa = Math.sin(a), sh = rad * 0.9 * sa * wag + lift, sw = rad * 1.08 * ca * wag;
        P[i] = x0 + side.x * sw + c.x * sh; P[i + 1] = y0 + side.y * sw + c.y * sh; P[i + 2] = z0 + side.z * sw + c.z * sh;
        nrm.copy(side).multiplyScalar(ca).addScaledVector(c, sa); Nn[i] = nrm.x; Nn[i + 1] = nrm.y; Nn[i + 2] = nrm.z;
        tint.copy(YOLK).lerp(BAND, band).multiplyScalar(0.62 + 0.38 * smooth(sa, -0.7, 0.35));
        C[i] = tint.r; C[i + 1] = tint.g; C[i + 2] = tint.b;
        Q[i] = ca * 0.19; Q[i + 1] = s * 0.55; Q[i + 2] = sa * 0.19;
      }
    }
    for (const a of Object.values(attr)) { a.clearUpdateRanges(); a.addUpdateRange(0, i); a.needsUpdate = true; }
    bodyGeo.setDrawRange(0, rings * SIDES * 6);
  };

  // Which way the grid runs at a cell, as an "up" for the screen: the mean of its two directions, so it stays square.
  const gridUp = (id, up, out) => {
    const n = V(cellPoint(id)), dir = (d) => V(cellPoint(next(id, d).id)).sub(n).projectOnPlane(n).normalize();
    const uu = dir(up).sub(dir(up + 2)), rr = dir(up + 3).sub(dir(up + 1)).normalize();
    return out.copy(uu.normalize()).add(n.cross(rr)).normalize();
  };
  let frames = { id: -1 };
  const upNow = new THREE.Vector3(), h = new THREE.Vector3(), fwd = new THREE.Vector3(), x = new THREE.Vector3(), v = new THREE.Vector3();

  const demo = !!(m.demo || headless);
  if (demo && !m.title) { mode = 'demo'; view = 1; }
  const api = {
    get game() { return game; }, get mode() { return mode; }, heard,
    // Begin a run, or go back to the title, where the snake wanders by itself.
    play(seed = Math.floor(Math.random() * 1e9)) { mode = 'play'; start(seed); },
    title() { mode = 'title'; start(Math.floor(Math.random() * 1e9)); },
    press(cmd) { return mode === 'play' && game.input(cmd); },
    resize: place,
    update(t, frame = 0) {
      const dt = clamp(t - lastT, 0, 0.1); lastT = t;
      kit.boil(Math.floor(frame / 3));                     // the clay is re-touched ten times a second, though the camera is smoother
      if (mode !== 'play' && game.state === 'playing') { const cmd = autopilot(game); if (cmd) game.input(cmd); }
      if (game.state === 'playing') deadAt = t;
      const T = stepTime(game.eaten);
      game.advance(dt);
      if (mode !== 'play' && game.state === 'over' && t - deadAt > 2) start(Math.floor(t * 1000) + 7);
      const over = game.state === 'over' ? t - deadAt + 1e-3 : 0;
      const goal = mode === 'title' ? 0 : 1; if (view !== goal) view = clamp(view + Math.sign(goal - view) * dt / 1.1, 0, 1);

      // Where the head is, and the line behind it.
      const p = game.graced || over ? 1 : game.p, cells = game.body;
      pts.length = 0; for (const id of cells) pts.push(V(cellPoint(id))); pts.push(V(cellPoint(game.ghost)));
      u0 = 1 - p; u1 = game.grew ? cells.length - 1 : cells.length - p;
      along(u0, h); fwd.copy(pts[0]).sub(pts[1]).projectOnPlane(h).normalize();
      x.crossVectors(fwd, h).normalize();
      wantQ.setFromRotationMatrix(mat4.makeBasis(x, h, v.copy(fwd).negate()));
      if (fresh) faceQ.copy(wantQ); else faceQ.slerp(wantQ, 1 - Math.exp(-dt * 22));

      for (const e of game.events.splice(0)) {
        heard.push(e);
        if (e === 'eat' || e === 'star') bulges.push(0);
        burst = { at: t, pos: h.clone(), kind: e };
      }
      bulges = bulges.map((b) => b + dt * 9).filter((b) => b < u1 - u0);
      bend(t, over);

      stand(head, h); head.quaternion.copy(faceQ);
      const since = t - burst.at, gulp = burst.kind === 'eat' || burst.kind === 'star' ? Math.max(0, 1 - since / 0.3) : 0;
      kit.squash(face, over ? 1 - 0.3 * Math.max(0, 1 - over / 0.35) * Math.sin(over * 18) - 0.12 : 1 + 0.18 * Math.sin(gulp * Math.PI));
      face.rotation.z = over ? 0.12 * Math.sin(over * 5) : 0;
      const flick = (t % 2.1) / 0.36; tongue.scale.z = over ? 1 : flick < 1 ? Math.max(0.05, Math.sin(flick * Math.PI)) : 0.05; tongue.visible = over > 0 || flick < 1;
      const blink = (t % 3.7) < 0.13 && !over; for (const e of eyes) { e.scale.set(1, blink ? 0.25 : 1, 1); e.userData.pupil.scale.setScalar(over ? 0.55 : 1); }
      dizzy.visible = over > 0.25; dizzy.position.y = 0.62; dizzy.rotation.y = t * 3;

      // Food: pops up out of the ground, then hops on the spot.
      if (game.food !== wasFood) { wasFood = game.food; foodAt = t; }
      apple.visible = game.food != null;
      if (apple.visible) {
        const j = kit.hop(t - foodAt, 1.1, 0.13), grow = kit.ease.back(clamp((t - foodAt) / 0.35, 0.02, 1));
        stand(apple, cellPoint(game.food), t * 0.6, j.y); kit.squash(apple, j.s); apple.scale.multiplyScalar(1.12 * grow);
      }
      if ((game.star?.id ?? null) !== wasStar) { wasStar = game.star?.id ?? null; starAt = t; }
      bonus.visible = !!game.star && (game.star.left > 12 || Math.floor(t * 7) % 2 === 0);
      if (bonus.visible) { stand(bonus, cellPoint(game.star.id), t * 2, 0.24 + 0.06 * Math.sin(t * 5)); bonus.scale.setScalar(1.15 * kit.ease.back(clamp((t - starAt) / 0.35, 0.02, 1))); }

      crumbs.forEach((b, k) => {
        b.visible = since < 0.55 && burst.kind != null; if (!b.visible) return;
        b.material = crumbMat[burst.kind] ?? crumbMat.star;
        const a = k / crumbs.length * TAU + burst.pos.x * 9, sp = 0.7 + hash(k, 70) * 0.6;
        x.crossVectors(burst.pos, Math.abs(burst.pos.y) < 0.9 ? UP : v.set(1, 0, 0)).normalize(); v.crossVectors(burst.pos, x);
        b.position.copy(burst.pos).multiplyScalar(R + 0.2 + 2.4 * since - 5.5 * since * since).addScaledVector(x, Math.cos(a) * sp * since * 1.4).addScaledVector(v, Math.sin(a) * sp * since * 1.4);
        b.scale.setScalar(1.5 * (1 - since / 0.6));
      });

      // Roll the planet so the head is on top and the grid's "up" points up the screen.
      if (frames.id !== cells[0] || frames.up !== game.up || frames.from !== cells[1]) {
        const same = frames.id === cells[1];
        frames = { id: cells[0], from: cells[1], up: game.up, a: same ? frames.b : gridUp(cells[0], game.up, new THREE.Vector3()), b: gridUp(cells[0], game.up, new THREE.Vector3()) };
      }
      upNow.copy(frames.a).lerp(frames.b, p).projectOnPlane(h).normalize();
      x.crossVectors(upNow, h);
      wantQ.setFromRotationMatrix(mat4.makeBasis(x, h, v.copy(upNow).negate())).invert();
      if (fresh) { world2.copy(wantQ); prev.copy(wantQ); } else world2.slerp(wantQ, 1 - Math.exp(-dt * 7));
      world.quaternion.copy(world2);
      if (!still) {                                         // the sky follows at a fifth of the speed
        dq.copy(world2).multiply(prev.invert()); if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
        sky.quaternion.premultiply(new THREE.Quaternion().slerp(dq, 0.2)).normalize();
        for (const [o, speed] of spin) o.rotateY(speed * dt);
      }
      prev.copy(world2);

      // The pointer to an apple that is out of sight.
      arrow.visible = false;
      if (game.food != null && mode !== 'title' && !over) {
        v.fromArray(cellPoint(game.food)).applyQuaternion(world2);
        if (v.y < 0.5) {
          const b = Math.hypot(v.x, v.z) > 0.05 ? Math.atan2(v.x, -v.z) : 0, reach = 0.42 + 0.02 * Math.sin(t * 8);
          arrow.visible = true;
          arrow.position.set(Math.sin(b) * Math.sin(reach), Math.cos(reach), -Math.cos(b) * Math.sin(reach)).multiplyScalar(R + 0.42);
          arrow.rotation.set(0, -b, 0); arrow.scale.setScalar(1.15);
        }
      }

      // Companions on the rim, wider out on a wide screen and above and below on a tall one.
      const wide = aspectNow >= 1, orbit = (o, a, rx, rz) => o.position.set(Math.cos(a) * rx, -0.6, Math.sin(a) * rz);
      const ma = 2.5 + (still ? 0 : t * 0.05), ra = 0.35 + (still ? 0 : -t * 0.3);
      orbit(moon, ma, wide ? 4.9 : 3.9, wide ? 3.9 : 5); moon.rotation.y = 0.15 * Math.sin(t * 0.7);
      orbit(rocket, ra, wide ? 4.35 : 3.75, wide ? 3.8 : 4.4);
      rocket.rotation.set(0, -ra, 0);                      // nose along the way it flies
      rocket.userData.flame.scale.set(1, 1, 0.8 + 0.5 * hash(Math.floor(t * 12), 3));

      place(aspectNow);
      if (over && over < 0.35 && !still) camera.position.x += 0.12 * Math.sin(over * 70) * (1 - over / 0.35);
      letters.forEach(({ o, y }, k) => { const j = still ? { y: 0, s: 1 } : kit.hop(Math.max(0, (t - k * 0.11) % 3.6 > 0.7 ? 0 : (t - k * 0.11) % 3.6), 0.7, 0.16); o.position.y = y + j.y; kit.squash(o, j.s); });
      fresh = false;
    },
  };
  start(m.seed ?? 3);
  api.update(0);
  return api;
}
