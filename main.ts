// High Noon on the Rug: a tiny software rasteriser that paints one wordless
// western standoff between a round robot vacuum and one stubborn sock.
// No dependencies: shapes are scan-converted at 3x and box-filtered down,
// then written as a PNG with node:zlib.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const S = 3;
const SW = W * S;
const buf = new Uint8ClampedArray(SW * SW * 3);
const mask = new Uint8Array(SW * SW);
let clipOn = false;

// ---------- colour helpers ----------
const hex = (h, a = 1) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), a];
const mix = (c1, c2, t) => [c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t, (c1[3] ?? 1) + ((c2[3] ?? 1) - (c1[3] ?? 1)) * t];
const grad = (stops, t) => {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const a = stops[i - 1], b = stops[i];
      return mix(a[1], b[1], (t - a[0]) / (b[0] - a[0] || 1));
    }
  }
  return stops[stops.length - 1][1];
};
const lin = (x0, y0, x1, y1, stops) => {
  const dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy;
  return (x, y) => grad(stops, ((x - x0) * dx + (y - y0) * dy) / l);
};
const rad = (cx, cy, r, stops, sx = 1, sy = 1) => (x, y) => grad(stops, Math.hypot((x - cx) / sx, (y - cy) / sy) / r);
const hash = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const vnoise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
let seed = 12345;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

// ---------- rasteriser ----------
function fillPoly(pts, paint) {
  const n = pts.length;
  if (n < 3) return;
  let minY = 1e9, maxY = -1e9;
  const P = pts.map((p) => [p[0] * S, p[1] * S]);
  for (const p of P) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
  const j0 = Math.max(0, Math.ceil(minY - 0.5)), j1 = Math.min(SW - 1, Math.floor(maxY - 0.5));
  const fn = typeof paint === "function";
  for (let j = j0; j <= j1; j++) {
    const y = j + 0.5;
    const xs = [];
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k] - 0.5)), i1 = Math.min(SW - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let i = i0; i <= i1; i++) {
        const idx = j * SW + i;
        if (clipOn && !mask[idx]) continue;
        const c = fn ? paint((i + 0.5) / S, y / S) : paint;
        const a = c[3] ?? 1;
        if (a <= 0) continue;
        const o = idx * 3;
        if (a >= 0.999) { buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; }
        else {
          buf[o] += (c[0] - buf[o]) * a;
          buf[o + 1] += (c[1] - buf[o + 1]) * a;
          buf[o + 2] += (c[2] - buf[o + 2]) * a;
        }
      }
    }
  }
}
function withClip(pts, fn) {
  mask.fill(0);
  const P = pts.map((p) => [p[0] * S, p[1] * S]);
  let minY = 1e9, maxY = -1e9;
  for (const p of P) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
  const j0 = Math.max(0, Math.ceil(minY - 0.5)), j1 = Math.min(SW - 1, Math.floor(maxY - 0.5));
  for (let j = j0; j <= j1; j++) {
    const y = j + 0.5, xs = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k] - 0.5)), i1 = Math.min(SW - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let i = i0; i <= i1; i++) mask[j * SW + i] = 1;
    }
  }
  clipOn = true;
  fn();
  clipOn = false;
}
const rect = (x, y, w, h, paint) => fillPoly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], paint);
function ellPts(cx, cy, rx, ry, rot = 0, n = 0) {
  const m = n || Math.max(24, Math.min(160, Math.round((rx + ry) * 0.9)));
  const out = [], cr = Math.cos(rot), sr = Math.sin(rot);
  for (let i = 0; i < m; i++) {
    const t = (i / m) * Math.PI * 2, x = Math.cos(t) * rx, y = Math.sin(t) * ry;
    out.push([cx + x * cr - y * sr, cy + x * sr + y * cr]);
  }
  return out;
}
const ell = (cx, cy, rx, ry, paint, rot = 0) => fillPoly(ellPts(cx, cy, rx, ry, rot), paint);
function spline(pts, closed = true, seg = 10) {
  const out = [], n = pts.length;
  const g = (i) => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const cnt = closed ? n : n - 1;
  for (let i = 0; i < cnt; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    for (let s = 0; s < seg; s++) {
      const t = s / seg, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}
const blob = (pts, paint, seg = 10) => fillPoly(spline(pts, true, seg), paint);
function line(x0, y0, x1, y1, w, paint) {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
  const nx = (-dy / l) * (w / 2), ny = (dx / l) * (w / 2);
  fillPoly([[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]], paint);
  if (w > 2.5) { ell(x0, y0, w / 2, w / 2, paint); ell(x1, y1, w / 2, w / 2, paint); }
}
function stroke(pts, w, paint) {
  for (let i = 0; i + 1 < pts.length; i++) line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, paint);
}
const bez = (p0, p1, p2, p3, n = 20) => {
  const o = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    o.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return o;
};
// arc of an axis-aligned ellipse from angle a0..a1 (radians, y down)
const arc = (cx, cy, rx, ry, a0, a1, n = 40) => {
  const o = [];
  for (let i = 0; i <= n; i++) {
    const t = a0 + ((a1 - a0) * i) / n;
    o.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]);
  }
  return o;
};
// soft round blot (used for glows, shadows, dust)
const glow = (cx, cy, r, col, a, sx = 1, sy = 1) =>
  ell(cx, cy, r * sx, r * sy, rad(cx, cy, 1, [[0, [col[0], col[1], col[2], a]], [1, [col[0], col[1], col[2], 0]]], r * sx, r * sy));

// ---------- palette ----------
const OUT = hex("#2a1a12");
const WOODA = hex("#8c5a34"), WOODB = hex("#74462a");

// ---------- 1. room ----------
const HZ = 440; // horizon / wall-floor line
const RUGFAR = 528; // far edge of the rug on screen
function wallColor(x, y) {
  const stripe = 0.5 + 0.5 * Math.sin(x * 0.19);
  const damask = vnoise(x * 0.05, y * 0.05);
  const base = mix(hex("#d9a45f"), hex("#b8793b"), Math.min(1, y / 430));
  const s = 1 + (stripe - 0.5) * 0.06 + (damask - 0.5) * 0.05;
  return [base[0] * s, base[1] * s, base[2] * s, 1];
}
function floorColor(x, y) {
  const dy = y - HZ;
  const u = (x - 512) / dy;
  const z = 380 / dy;
  if (y >= RUGFAR) {
    // ---- rug ----
    const e = y - RUGFAR; // px from the far edge, grows toward camera
    const weave = (vnoise(x * 0.9, y * 0.9) - 0.5) * 7;
    let c;
    if (e < 5) c = hex("#ecd9a8"); // fringe line
    else if (e < 16) c = hex("#1f2b5a");
    else if (e < 20) c = hex("#ecd9a8");
    else if (e < 40) {
      // red band with dots
      const d = Math.abs(((u * 2.2) % 1 + 1) % 1 - 0.5);
      c = d < 0.12 ? hex("#e7c277") : hex("#a02430");
    } else if (e < 45) c = hex("#ecd9a8");
    else {
      // field: diamond lattice, perspective correct
      const a = u * 2.6, b = z * 2.6;
      const fa = (((a + b) % 1) + 1) % 1, fb = (((a - b) % 1) + 1) % 1;
      const d = Math.abs(fa - 0.5) + Math.abs(fb - 0.5);
      const cell = Math.floor(a + b) + Math.floor(a - b);
      const dist = Math.min(fa, 1 - fa, fb, 1 - fb);
      if (dist < 0.05) c = hex("#a97b46");
      else if (d < 0.2) c = ((cell & 1) === 0 ? hex("#b8975e") : hex("#8a5a34"));
      else c = ((cell & 1) === 0 ? hex("#6e1a24") : hex("#1a2348"));
    }
    // soft shadow of the rug edge falling on floor handled elsewhere; light falloff to the front
    const k = 1 - Math.min(0.28, (y - 700) / 1500);
    return [c[0] * k + weave, c[1] * k + weave, c[2] * k + weave, 1];
  }
  // ---- wooden floor between the baseboard and the rug ----
  const plank = Math.floor(u * 0.9);
  const seam = Math.abs(u * 0.9 - Math.round(u * 0.9));
  const grain = vnoise(u * 4 + plank * 7, z * 0.3) * 0.25 + vnoise(u * 20, z * 2) * 0.1;
  const pc = plank & 1 ? WOODA : WOODB;
  let k = 0.9 + grain * 0.4;
  if (seam * dy < 1.2) k *= 0.55;
  const shade = 1 - Math.max(0, 1 - (y - HZ) / 14) * 0.5;
  const near = Math.max(0, 1 - (RUGFAR - y) / 10) * 0.5; // contact shadow of the rug
  return [pc[0] * k * shade * (1 - near), pc[1] * k * shade * (1 - near), pc[2] * k * shade * (1 - near), 1];
}
function drawRoom() {
  rect(0, 0, W, HZ, wallColor);
  // wainscot / baseboard
  rect(0, 392, W, 48, lin(0, 392, 0, 440, [[0, hex("#7c4a26")], [1, hex("#5a3319")]]));
  rect(0, 388, W, 6, hex("#c99a5a"));
  rect(0, HZ - 10, W, 10, hex("#46250f"));
  rect(0, HZ, W, 1024 - HZ, floorColor);
}

function drawWindow() {
  // blazing high-noon window
  rect(46, 56, 262, 288, hex("#4b2c16"));
  rect(58, 68, 238, 264, lin(0, 68, 0, 332, [[0, hex("#fff6d0")], [0.6, hex("#ffe08a")], [1, hex("#ffb858")]]));
  glow(177, 190, 150, hex("#ffffff"), 0.9);
  ell(177, 170, 56, 56, rad(177, 170, 56, [[0, hex("#ffffff")], [0.7, hex("#fffbe0")], [1, hex("#ffe9a0")]]));
  // mullions
  rect(172, 68, 10, 264, hex("#4b2c16"));
  rect(58, 196, 238, 10, hex("#4b2c16"));
  rect(40, 340, 274, 14, hex("#6a3d1e"));
  // curtains
  blob([[58, 62], [100, 70], [92, 150], [100, 240], [84, 332], [58, 334]], hex("#9c2f2a"), 8);
  blob([[296, 62], [254, 70], [262, 150], [254, 240], [270, 332], [296, 334]], hex("#9c2f2a"), 8);
  for (const x of [72, 86]) stroke([[x, 76], [x + 4, 190], [x - 2, 322]], 3, hex("#7a2020", 0.7));
  for (const x of [272, 284]) stroke([[x, 76], [x - 4, 190], [x + 2, 322]], 3, hex("#7a2020", 0.7));
}
function drawClock() {
  // cuckoo clock that says high noon
  const cx = 600, top = 70;
  fillPoly([[cx - 100, top + 70], [cx, top], [cx + 100, top + 70]], hex("#5b3217"));
  fillPoly([[cx - 90, top + 66], [cx, top + 8], [cx + 90, top + 66]], hex("#7a4522"));
  rect(cx - 82, top + 68, 164, 150, lin(cx - 82, 0, cx + 82, 0, [[0, hex("#7a4522")], [0.5, hex("#9a5c30")], [1, hex("#6a3a1c")]]));
  // little door and the bird
  rect(cx - 22, top + 78, 44, 40, hex("#24120a"));
  ell(cx, top + 100, 17, 15, hex("#e8b23a"));
  fillPoly([[cx + 12, top + 96], [cx + 34, top + 100], [cx + 12, top + 106]], hex("#e8631d"));
  ell(cx + 5, top + 94, 3, 3, hex("#ffffff"));
  ell(cx + 6, top + 94, 1.4, 1.4, hex("#000000"));
  // clock face
  ell(cx, top + 168, 44, 44, hex("#2a160a"));
  ell(cx, top + 168, 39, 39, rad(cx, top + 168, 39, [[0, hex("#fffbea")], [1, hex("#e8d8a8")]]));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    line(cx + Math.sin(a) * 32, top + 168 - Math.cos(a) * 32, cx + Math.sin(a) * 37, top + 168 - Math.cos(a) * 37, i % 3 === 0 ? 3 : 1.6, hex("#2a160a"));
  }
  line(cx, top + 168, cx, top + 168 - 28, 3.5, hex("#2a160a"));
  line(cx, top + 168, cx, top + 168 - 20, 4.5, hex("#2a160a"));
  ell(cx, top + 168, 4, 4, hex("#2a160a"));
  // weights and pendulum
  stroke([[cx - 40, top + 220], [cx - 40, top + 262]], 2, hex("#caa24a"));
  blob(ellPts(cx - 40, top + 275, 9, 14), hex("#caa24a"));
  stroke([[cx + 40, top + 220], [cx + 40, top + 256]], 2, hex("#caa24a"));
  blob(ellPts(cx + 40, top + 269, 9, 14), hex("#caa24a"));
}
function drawSofa() {
  // sofa on the far left: dust-bunny spectators lurk in the gap below it
  rect(0, 262, 190, 150, lin(0, 262, 0, 412, [[0, hex("#4a2a2a")], [1, hex("#2c1818")]]));
  rect(0, 232, 54, 170, hex("#3a2020"));
  rect(0, 392, 214, 36, hex("#1e0f0f"));
  for (const x of [8, 196]) rect(x, 426, 14, 24, hex("#2a1608"));
  // dust-bunny audience
  const eyes = [[56, 408], [102, 413], [152, 407]];
  for (const [x, y] of eyes) {
    for (let i = 0; i < 36; i++) {
      const a = rnd() * Math.PI * 2, r = 4 + rnd() * 10;
      stroke([[x, y], [x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8 - 2]], 2, hex("#8a8076"));
    }
    ell(x, y, 10, 9, hex("#a89d90"));
    ell(x - 4, y - 2, 4.4, 5, hex("#ffffff"));
    ell(x + 4.5, y - 2, 4.4, 5, hex("#ffffff"));
    ell(x - 3, y - 1.5, 1.9, 2.6, hex("#000000"));
    ell(x + 5.6, y - 1.5, 1.9, 2.6, hex("#000000"));
  }
}
function drawCactus() {
  // potted cactus in the far right corner
  rect(930, 372, 74, 70, hex("#a8532b"));
  rect(924, 366, 86, 14, hex("#c76a3a"));
  blob([[950, 372], [948, 290], [957, 270], [974, 268], [982, 290], [980, 372]], hex("#3f8a4a"), 8);
  blob([[948, 330], [926, 328], [918, 296], [930, 292], [936, 312], [950, 314]], hex("#3f8a4a"), 8);
  blob([[982, 322], [1004, 322], [1010, 292], [998, 288], [992, 306], [980, 308]], hex("#3f8a4a"), 8);
  for (const [x, y] of [[960, 290], [968, 316], [958, 344], [926, 304], [1000, 300]]) line(x, y, x + 5, y - 4, 1.6, hex("#f3ecd0"));
  glow(1000, 280, 60, hex("#ffd890"), 0.15);
}
function drawBeams() {
  // hot sun shafts from the window sweeping across the wall and floor
  fillPoly([[300, 70], [420, 70], [980, 760], [640, 760]], lin(300, 70, 900, 760, [[0, hex("#fff2b0", 0.20)], [1, hex("#fff2b0", 0.0)]]));
  fillPoly([[260, 200], [330, 330], [760, 1024], [520, 1024]], lin(280, 200, 700, 1000, [[0, hex("#fff2b0", 0.18)], [1, hex("#fff2b0", 0.0)]]));
}

// ---------- 2. the vacuum (left rival) ----------
const VX = 262, VT = 636, VRX = 190, VRY = 54, VH = 118, VB = VT + VH;
const wallY = (x, off) => VT + off + VRY * Math.sqrt(Math.max(0, 1 - ((x - VX) / VRX) ** 2));
function bandPoly(o0, o1) {
  const top = [], bot = [];
  for (let i = 0; i <= 50; i++) {
    const x = VX - VRX + (2 * VRX * i) / 50;
    top.push([x, wallY(x, o0)]);
    bot.push([x, wallY(x, o1)]);
  }
  return top.concat(bot.reverse());
}
function drawVacuumBody() {
  // contact shadow on the rug
  ell(VX + 16, VB + 18, VRX + 26, 38, rad(VX + 16, VB + 18, 1, [[0, hex("#1a0808", 0.75)], [0.7, hex("#1a0808", 0.45)], [1, hex("#1a0808", 0)]], VRX + 26, 38));
  // side wall
  fillPoly(bandPoly(0, VH), lin(VX - VRX, 0, VX + VRX, 0, [[0, hex("#262a35")], [0.3, hex("#6a7080")], [0.42, hex("#bfc5d2")], [0.55, hex("#6a7080")], [1, hex("#1c1f28")]]));
  // glossy black visor band that holds the face
  fillPoly(bandPoly(14, 76), lin(0, VT + 20, 0, VT + 110, [[0, hex("#101218")], [1, hex("#06070a")]]));
  stroke(bandPoly(14, 14).slice(0, 51).map(([x, y]) => [x, y + 1]), 2, hex("#8892a8", 0.6));
  // bottom rubber lip
  fillPoly(bandPoly(90, VH), lin(0, VT + 90, 0, VB + 40, [[0, hex("#14161c")], [1, hex("#0a0b0e")]]));
  // belt
  fillPoly(bandPoly(78, 92), lin(0, VT + 78, 0, VT + 100, [[0, hex("#a0652e")], [1, hex("#6b3d18")]]));
  for (let x = VX - VRX + 14; x < VX + VRX - 8; x += 18) {
    const y = wallY(x, 85);
    ell(x, y, 2.2, 1.6, hex("#e8c690"));
  }
  // gold buckle
  const bx = VX + 6, by = wallY(bx, 85);
  rect(bx - 17, by - 14, 34, 28, hex("#7a5410"));
  rect(bx - 14, by - 11, 28, 22, lin(bx - 14, by - 11, bx + 14, by + 11, [[0, hex("#ffe27a")], [1, hex("#c28a1a")]]));
  rect(bx - 8, by - 5, 16, 10, hex("#8a5f12"));
  // top surface
  ell(VX, VT, VRX, VRY, hex("#323640"));
  ell(VX, VT - 2, VRX - 7, VRY - 4, rad(VX - 70, VT - 22, 1, [[0, hex("#f2f4fb")], [0.6, hex("#b4bac8")], [1, hex("#7b8294")]], 230, 70));
  // vent slots around the top
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.12 + 0.095 * i);
    const x0 = VX + Math.cos(a) * 150, y0 = VT - 2 + Math.sin(a) * 36;
    const x1 = VX + Math.cos(a) * 168, y1 = VT - 2 + Math.sin(a) * 41;
    line(x0, y0, x1, y1, 3.2, hex("#4c5262"));
  }
  // red status LED button
  ell(VX + 112, VT + 12, 26, 8, hex("#3a3d48"));
  ell(VX + 112, VT + 10, 20, 6, rad(VX + 112, VT + 10, 1, [[0, hex("#ffe0d0")], [0.4, hex("#ff4a3a")], [1, hex("#b0120e")]], 20, 6));
  glow(VX + 112, VT + 10, 40, hex("#ff3020"), 0.45, 1.4, 0.5);
}
function drawVacuumFace() {
  // glowing angry slit eyes behind the visor
  const eyes = [[VX - 22, 1], [VX + 112, -1]]; // [x, side]
  for (const [ex, side] of eyes) {
    const ey = wallY(ex, 36);
    glow(ex, ey, 54, hex("#ff5030"), 0.5, 1.2, 0.6);
    // slit: the inner end drops, which reads as a scowl
    const tilt = side === 1 ? 1 : -1;
    const p = [
      [ex - 30, ey - 12 * tilt - 4], [ex + 30, ey + 12 * tilt - 4],
      [ex + 28, ey + 12 * tilt + 8], [ex - 28, ey - 12 * tilt + 8],
    ];
    fillPoly(p, lin(0, ey - 14, 0, ey + 12, [[0, hex("#ff9a3a")], [0.5, hex("#fff0c0")], [1, hex("#ff4a2a")]]));
    // squinting heavy lid
    const lid = [
      [ex - 36, ey - 24 * tilt - 12], [ex + 36, ey + 24 * tilt - 12],
      [ex + 32, ey + 12 * tilt - 3], [ex - 32, ey - 12 * tilt - 3],
    ];
    fillPoly(lid, hex("#080a0e"));
    // pupil dot looking at the sock
    ell(ex + 14, ey + 2, 5, 6, hex("#2a0a04"));
    ell(ex + 12, ey, 1.6, 1.8, hex("#ffffff"));
  }
  // gritted-teeth grille mouth
  const mx = VX + 46, my = wallY(mx, 66);
  rect(mx - 40, my - 6, 80, 12, hex("#181a20"));
  for (let i = -3; i <= 3; i++) line(mx + i * 11, my - 5, mx + i * 11, my + 5, 2, hex("#c8ccd6"));
  rect(mx - 40, my - 1, 80, 2.4, hex("#c8ccd6"));
  // small star sheriff badge
  const sx = VX - 100, sy = wallY(sx, 44);
  const star = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 7 : 17;
    star.push([sx + Math.cos(a) * r * 1.0, sy + Math.sin(a) * r * 1.0]);
  }
  fillPoly(star, lin(sx - 17, sy - 17, sx + 17, sy + 17, [[0, hex("#fff2a8")], [1, hex("#c8901c")]]));
  ell(sx, sy, 3.2, 3.2, hex("#7a5410"));
}
function drawVacuumHat() {
  const hx = VX - 24, hy = VT - 36;
  // crown
  blob([[hx - 62, hy + 6], [hx - 56, hy - 36], [hx - 30, hy - 66], [hx - 6, hy - 52], [hx + 18, hy - 66], [hx + 52, hy - 36], [hx + 64, hy + 6]], lin(hx - 60, 0, hx + 60, 0, [[0, hex("#6b3d1c")], [0.5, hex("#9a6330")], [1, hex("#5a3016")]]), 8);
  // dent shadow
  stroke([[hx - 6, hy - 52], [hx - 4, hy - 22]], 7, hex("#4b280f", 0.55));
  // band
  fillPoly([[hx - 62, hy - 6], [hx + 62, hy - 6], [hx + 66, hy + 8], [hx - 66, hy + 8]], hex("#2a1608"));
  rect(hx - 6, hy - 6, 14, 14, hex("#e8c24a"));
  // wide brim, tilted
  blob(ellPts(hx, hy + 12, 124, 30, -0.1), lin(hx - 124, 0, hx + 124, 0, [[0, hex("#4f2a12")], [0.5, hex("#8a5629")], [1, hex("#4a260f")]]), 8);
  blob(ellPts(hx + 4, hy + 8, 108, 22, -0.1), lin(hx - 100, 0, hx + 100, 0, [[0, hex("#6a3c1c")], [0.5, hex("#a8703a")], [1, hex("#603514")]]), 8);
  // shadow cast by the brim over the visor
  fillPoly([[hx - 110, hy + 24], [hx + 118, hy + 30], [hx + 150, hy + 54], [hx - 90, hy + 52]], hex("#000000", 0.32));
}
function drawVacuumHand() {
  // holster on the right flank with a tiny handheld vac in it
  const hx = VX + VRX - 6, hy = VT + 80;
  // grip of the tiny vac
  blob([[hx + 6, hy - 6], [hx + 22, hy - 36], [hx + 42, hy - 40], [hx + 44, hy - 24], [hx + 30, hy - 2]], lin(0, hy - 40, 0, hy, [[0, hex("#4a7aa8")], [1, hex("#274866")]]), 6);
  line(hx + 40, hy - 40, hx + 52, hy - 56, 11, hex("#8a8f9c"));
  ell(hx + 56, hy - 62, 12, 6, hex("#c8ccd6"), -0.7);
  // pouch
  blob([[hx - 6, hy - 14], [hx + 36, hy - 14], [hx + 42, hy + 50], [hx + 20, hy + 62], [hx - 8, hy + 50]], lin(hx, 0, hx + 40, 0, [[0, hex("#b97d3f")], [1, hex("#744418")]]), 6);
  stroke([[hx - 4, hy + 4], [hx + 38, hy + 4]], 3, hex("#4a2a0e"));
  line(hx + 6, hy + 14, hx + 6, hy + 44, 2, hex("#e8c690"));
  // the side brush "hand": spidery arm and splayed bristle fingers
  const wrist = [hx + 56, hy - 76];
  stroke(spline([[VX + 148, VT + 24], [VX + 188, VT - 20], [hx + 70, hy - 118], wrist], false, 8), 8, hex("#2e323d"));
  stroke(spline([[VX + 148, VT + 24], [VX + 188, VT - 20], [hx + 70, hy - 118], wrist], false, 8), 4, hex("#9aa2b4"));
  ell(wrist[0], wrist[1], 11, 11, hex("#2e323d"));
  ell(wrist[0] - 2, wrist[1] - 2, 5, 5, hex("#9aa2b4"));
  const ang = [-0.45, -0.1, 0.25, 0.6, 0.95];
  for (const a of ang) {
    const len = 54 + (a === 0.25 ? 8 : 0);
    const ex = wrist[0] + Math.sin(a + 0.15) * len, ey = wrist[1] + Math.cos(a + 0.15) * len * 0.95;
    stroke([[wrist[0], wrist[1]], [(wrist[0] + ex) / 2 + 3, (wrist[1] + ey) / 2 - 3], [ex, ey]], 5, hex("#e8a02a"));
    ell(ex, ey, 3.4, 3.4, hex("#ffd47a"));
  }
  // twitch marks: that hand is about to move
  for (const [dx, dy, l] of [[-24, -4, 20], [-30, 14, 22], [-18, 30, 18]]) stroke([[wrist[0] + dx - l, wrist[1] + dy - 6], [wrist[0] + dx, wrist[1] + dy]], 2.4, hex("#fff4c8", 0.85));
}

// ---------- 3. the sock (right rival) ----------
const SKX = 826;
function sockOutline() {
  return [
    [SKX - 66, 478], [SKX + 6, 468], [SKX + 78, 480], [SKX + 84, 560], [SKX + 76, 630], [SKX + 100, 690],
    [SKX + 98, 754], [SKX + 58, 788], [SKX - 40, 794], [SKX - 130, 794], [SKX - 188, 786], [SKX - 214, 758],
    [SKX - 196, 722], [SKX - 130, 706], [SKX - 78, 698], [SKX - 64, 650], [SKX - 72, 560],
  ];
}
function drawSock() {
  const out = sockOutline();
  // contact shadow
  ell(SKX - 40, 800, 190, 26, rad(SKX - 40, 800, 1, [[0, hex("#1a0808", 0.75)], [0.7, hex("#1a0808", 0.4)], [1, hex("#1a0808", 0)]], 190, 26));
  // body, fluffy off-white wool, shaded lumpy
  blob(out, lin(SKX - 214, 0, SKX + 100, 0, [[0, hex("#e8e0cc")], [0.45, hex("#faf4e4")], [1, hex("#bfb49a")]]), 12);
  withClip(spline(out, true, 12), () => {
    // wool grain
    for (let i = 0; i < 140; i++) {
      const x = SKX - 210 + rnd() * 310, y = 470 + rnd() * 330;
      line(x, y, x + 7, y + 2, 1.6, hex("#9a8f78", 0.28));
    }
    // heel gusset
    fillPoly(spline([[SKX + 30, 640], [SKX + 98, 668], [SKX + 100, 760], [SKX + 40, 790], [SKX + 20, 720]], true, 8), hex("#a0937a", 0.55));
    // ankle crease shadow
    stroke(spline([[SKX - 66, 690], [SKX - 20, 664], [SKX + 40, 660]], false, 8), 6, hex("#7a6e58", 0.45));
    // toe cap
    fillPoly(spline([[SKX - 214, 744], [SKX - 190, 716], [SKX - 150, 712], [SKX - 148, 790], [SKX - 196, 790]], true, 8), hex("#e8e0cc", 0.0));
    // belly-light on the foot
    glow(SKX - 100, 740, 110, hex("#ffffff"), 0.35, 1.3, 0.4);
    // darn patch and stitches
    rect(SKX + 8, 716, 44, 36, hex("#7e9c5a", 0.9));
    for (let i = 0; i < 6; i++) { line(SKX + 10, 720 + i * 6, SKX + 50, 720 + i * 6, 1.4, hex("#2a3a14", 0.8)); }
  });
  // toe hole with a pink toe poking out
  ell(SKX - 188, 772, 15, 10, hex("#3a1a1a"));
  blob(ellPts(SKX - 190, 768, 11, 8), hex("#f2a79a"));
  line(SKX - 195, 764, SKX - 188, 764, 1.5, hex("#d97d6e"));
  // slumped red/navy cuff
  const cuff = spline([[SKX - 72, 482], [SKX + 6, 470], [SKX + 82, 482], [SKX + 88, 530], [SKX + 8, 546], [SKX - 78, 532]], true, 8);
  fillPoly(cuff, hex("#c9302c"));
  withClip(cuff, () => {
    for (let i = -4; i <= 6; i++) rect(SKX - 80 + i * 26, 460, 12, 100, hex("#233564"));
    rect(SKX - 90, 470, 190, 8, hex("#ffffff", 0.18));
  });
  stroke(spline([[SKX - 78, 532], [SKX + 8, 546], [SKX + 88, 530]], false, 8), 4, hex("#5a1210", 0.7));
  // fold-over lip shadow
  stroke(spline([[SKX - 70, 560], [SKX + 10, 574], [SKX + 80, 560]], false, 8), 4, hex("#8a7e66", 0.6));
  // spur on the heel
  line(SKX + 94, 774, SKX + 124, 784, 4, hex("#caa24a"));
  const spur = [];
  for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, r = i % 2 ? 6 : 14; spur.push([SKX + 130 + Math.cos(a) * r, SKX * 0 + 786 + Math.sin(a) * r]); }
  fillPoly(spur, lin(0, 770, 0, 802, [[0, hex("#ffe27a")], [1, hex("#b8821a")]]));
  ell(SKX + 130, 786, 3, 3, hex("#5a3a08"));
}
function drawSockFace() {
  const fx = SKX + 4;
  // brows: heavy, level, unimpressed
  const eyeY = 612;
  for (const sx of [-34, 38]) {
    // eye: narrow squint, lids pinched
    const x = fx + sx;
    ell(x, eyeY, 21, 12, hex("#fffdf2"));
    ell(x - 8, eyeY + 1, 6.5, 7.5, hex("#2a1a0e"));
    ell(x - 10, eyeY - 1, 2, 2.2, hex("#ffffff"));
    // upper lid
    fillPoly([[x - 25, eyeY - 4], [x + 25, eyeY - 4], [x + 21, eyeY - 15], [x - 21, eyeY - 15]].map((p, i) => [p[0], p[1] + 6]), hex("#e6dcc0"));
    stroke([[x - 24, eyeY - 2], [x + 24, eyeY - 2]], 3.2, OUT);
    // lower bag
    stroke(spline([[x - 18, eyeY + 15], [x, eyeY + 20], [x + 18, eyeY + 15]], false, 6), 2.2, hex("#8a7e66"));
  }
  // thick brows pulled down toward the middle
  stroke([[fx - 66, eyeY - 30], [fx - 14, eyeY - 18]], 8, hex("#4a3a24"));
  stroke([[fx + 74, eyeY - 30], [fx + 22, eyeY - 18]], 8, hex("#4a3a24"));
  // lint nose
  ell(fx + 2, 646, 11, 8, hex("#d9cfb8"));
  stroke([[fx - 3, 648], [fx + 7, 648]], 1.6, hex("#8a7e66"));
  // handlebar lint moustache
  const mo = [[fx - 56, 674], [fx - 40, 658], [fx - 16, 660], [fx + 2, 668], [fx + 20, 660], [fx + 44, 658], [fx + 62, 674], [fx + 44, 676], [fx + 20, 674], [fx + 2, 680], [fx - 16, 674], [fx - 40, 676]];
  blob(mo, hex("#9a8f78"), 8);
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2, x = fx + (rnd() - 0.5) * 100, y = 668 + (rnd() - 0.5) * 12;
    stroke([[x, y], [x + Math.cos(a) * 5, y + Math.sin(a) * 5]], 1.4, hex("#b5aa92"));
  }
  stroke(spline([[fx - 60, 678], [fx - 66, 690], [fx - 58, 696]], false, 6), 3, hex("#9a8f78"));
  stroke(spline([[fx + 66, 678], [fx + 72, 690], [fx + 64, 696]], false, 6), 3, hex("#9a8f78"));
  // thin set mouth with a loose-thread cheroot
  stroke(spline([[fx - 22, 694], [fx, 700], [fx + 22, 694]], false, 6), 3, OUT);
  stroke([[fx + 20, 694], [fx + 62, 686]], 3, hex("#c9302c"));
  ell(fx + 64, 685, 3.2, 3.2, hex("#ff9a3a"));
  glow(fx + 64, 685, 12, hex("#ffb060"), 0.7);
  // wisp of smoke
  stroke(spline([[fx + 66, 676], [fx + 74, 654], [fx + 62, 636], [fx + 72, 614]], false, 8), 3, hex("#e8dfd0", 0.6));
  // sweat drop on the vacuum's side of the face, the only one nervous here is the viewer
  // frayed thread hanging by the hip like a gunslinger's fingers
  const hipX = SKX - 78, hipY = 700;
  for (const [dx, dy] of [[-18, 34], [-6, 44], [8, 40], [20, 30]]) stroke(spline([[hipX, hipY], [hipX + dx * 0.4 - 4, hipY + dy * 0.6], [hipX + dx, hipY + dy]], false, 6), 2.6, hex("#e8dfc4"));
  ell(hipX - 4, hipY - 2, 7, 6, hex("#e8dfc4"));
}

// ---------- 4. dust, tumbleweed, drama ----------
function puff(cx, cy, r, a = 0.55) {
  const col = hex("#e8d2a8");
  for (let i = 0; i < 7; i++) {
    const ang = rnd() * Math.PI * 2, d = rnd() * r * 0.8;
    const x = cx + Math.cos(ang) * d * 1.3, y = cy + Math.sin(ang) * d * 0.55;
    const rr = r * (0.35 + rnd() * 0.4);
    ell(x, y, rr, rr * 0.8, rad(x, y, 1, [[0, [col[0], col[1], col[2], a]], [0.7, [col[0], col[1], col[2], a * 0.6]], [1, [col[0], col[1], col[2], 0]]], rr, rr * 0.8));
  }
}
function drawTumbleweed() {
  const tx = 560, ty = 858, r = 42;
  ell(tx + 6, ty + r - 8, r + 8, 12, rad(tx + 6, ty + r - 8, 1, [[0, hex("#1a0808", 0.6)], [1, hex("#1a0808", 0)]], r + 8, 12));
  ell(tx, ty, r, r, rad(tx - 14, ty - 16, r * 1.4, [[0, hex("#c8bca8")], [1, hex("#7a6e5e")]]));
  for (let i = 0; i < 120; i++) {
    const a = rnd() * Math.PI * 2, d = r * (0.2 + rnd() * 0.9);
    const x = tx + Math.cos(a) * d, y = ty + Math.sin(a) * d;
    const b = a + (rnd() - 0.5) * 2.2;
    const l = 14 + rnd() * 26;
    stroke(spline([[x, y], [x + Math.cos(b) * l * 0.5 + 3, y + Math.sin(b) * l * 0.5 - 3], [x + Math.cos(b + 0.6) * l, y + Math.sin(b + 0.6) * l]], false, 6), 2.2, mix(hex("#8a8072"), hex("#e0d6c4"), rnd()));
  }
  // nervous eyes, looking left then right
  for (const [ex, px] of [[tx - 16, -3], [tx + 14, 3.5]]) {
    ell(ex, ty - 4, 11, 12.5, hex("#ffffff"));
    ell(ex + px, ty - 2, 4.6, 5.2, hex("#000000"));
    ell(ex + px - 1, ty - 3.6, 1.4, 1.5, hex("#ffffff"));
  }
  stroke(spline([[tx - 12, ty + 22], [tx - 4, ty + 16], [tx + 4, ty + 22], [tx + 12, ty + 16]], false, 6), 2.4, hex("#3a3024"));
  // single sweat drop
  blob([[tx + 36, ty - 40], [tx + 41, ty - 28], [tx + 36, ty - 22], [tx + 31, ty - 28]], hex("#9fd4f2"), 6);
  // speed ticks: it is blowing past
  for (const [dx, dy] of [[-r - 10, -14], [-r - 22, 4], [-r - 6, 20]]) stroke([[tx + dx - 30, ty + dy], [tx + dx, ty + dy]], 3, hex("#fff2c8", 0.75));
}
function drawDramaOverlay() {
  // wind gusts of dust across the standoff
  for (const [x, y, l] of [[430, 560, 90], [470, 585, 120], [650, 548, 80], [700, 575, 110]]) {
    stroke(spline([[x, y], [x + l * 0.5, y - 6], [x + l, y + 2]], false, 8), 3, hex("#fff2c8", 0.5));
  }
  puff(500, 835, 54, 0.5);
  puff(620, 846, 50, 0.45);
  puff(110, 805, 70, 0.4);
  puff(980, 820, 54, 0.4);
  puff(405, 800, 36, 0.4);
  // sun glare on the rug near the middle
  glow(530, 780, 160, hex("#fff0b0"), 0.2, 1.8, 0.35);
  // warm rim light from the window on the vacuum's lit flank and top edge, so the left rival
  // is as readable as the pale sock on the right
  glow(VX - 120, VT + 70, 120, hex("#ffc880"), 0.28, 1.3, 0.8);
  stroke(arc(VX, VT - 2, VRX - 7, VRY - 4, Math.PI * 1.05, Math.PI * 1.55, 30), 4, hex("#fff0c8", 0.7));
  glow(VX - 20, VB + 6, 150, hex("#ffd9a0"), 0.18, 1.5, 0.3);
  // the classic duel glint: a four-point twinkle on the brush tips and the sock's cheroot
  for (const [gx, gy, gs] of [[522, 700, 22], [892, 686, 18]]) {
    glow(gx, gy, gs * 1.4, hex("#ffffff"), 0.6);
    fillPoly([[gx, gy - gs], [gx + 3, gy - 3], [gx + gs, gy], [gx + 3, gy + 3], [gx, gy + gs], [gx - 3, gy + 3], [gx - gs, gy], [gx - 3, gy - 3]], hex("#ffffff", 0.95));
  }
}

// ---------- 5. finishing ----------
function finish() {
  const out = Buffer.alloc(W * W * 3);
  const f = 1 / (S * S);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < S; j++) {
        const o = ((y * S + j) * SW + x * S) * 3;
        for (let i = 0; i < S; i++) { r += buf[o + i * 3]; g += buf[o + i * 3 + 1]; b += buf[o + i * 3 + 2]; }
      }
      r *= f; g *= f; b *= f;
      // cinematic vignette and warm grade
      const dx = (x - 540) / 560, dy = (y - 560) / 560;
      const v = 1 - 0.5 * Math.min(1, Math.max(0, (Math.hypot(dx, dy) - 0.5) / 0.75)) ** 1.6;
      r = r * v * 1.06 + 4; g = g * v * 1.0 + 1; b = b * v * 0.9;
      const o2 = (y * W + x) * 3;
      out[o2] = Math.max(0, Math.min(255, r));
      out[o2 + 1] = Math.max(0, Math.min(255, g));
      out[o2 + 2] = Math.max(0, Math.min(255, b));
    }
  }
  return out;
}
function crc32(b) {
  let c, crc = -1;
  for (let n = 0; n < b.length; n++) {
    c = (crc ^ b[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(rgb, quant) {
  const rowLen = W * 3;
  const raw = Buffer.alloc((rowLen + 1) * W);
  const mskq = 0xff << quant & 0xff;
  for (let y = 0; y < W; y++) {
    const cur = Buffer.alloc(rowLen), prev = y ? rgb.subarray((y - 1) * rowLen, y * rowLen) : Buffer.alloc(rowLen);
    for (let i = 0; i < rowLen; i++) cur[i] = rgb[y * rowLen + i] & mskq | (quant ? 1 << (quant - 1) : 0);
    if (y) for (let i = 0; i < rowLen; i++) prev[i] = prev[i]; // noop, prev is the raw row
    // choose the best filter per row by minimum sum of absolute values
    let best = 0, bestScore = Infinity, bestRow = cur;
    for (let ft = 0; ft < 5; ft++) {
      const row = Buffer.alloc(rowLen);
      let sc = 0;
      for (let i = 0; i < rowLen; i++) {
        const a = i >= 3 ? cur[i - 3] : 0, b = y ? pq(rgb, y - 1, i, quant) : 0, c = i >= 3 && y ? pq(rgb, y - 1, i - 3, quant) : 0;
        let p = 0;
        if (ft === 0) p = 0; else if (ft === 1) p = a; else if (ft === 2) p = b; else if (ft === 3) p = (a + b) >> 1;
        else { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        const v = (cur[i] - p) & 255; row[i] = v; sc += v < 128 ? v : 256 - v;
      }
      if (sc < bestScore) { bestScore = sc; best = ft; bestRow = row; }
    }
    raw[y * (rowLen + 1)] = best;
    bestRow.copy(raw, y * (rowLen + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
function pq(rgb, y, i, quant) {
  const mq = 0xff << quant & 0xff;
  return rgb[y * W * 3 + i] & mq | (quant ? 1 << (quant - 1) : 0);
}

// ---------- compose ----------
drawRoom();
drawWindow();
drawClock();
drawSofa();
drawCactus();
drawBeams();
drawVacuumBody();
drawVacuumFace();
drawVacuumHat();
drawVacuumHand();
drawSock();
drawSockFace();
drawTumbleweed();
drawDramaOverlay();

const rgb = finish();
let png = encodePng(rgb, 0);
for (let q = 1; png.length > 1000000 && q <= 5; q++) png = encodePng(rgb, q);
const dir = process.env.OUTPUT_DIR || "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/entry.png`, png);
console.log(`wrote ${dir}/entry.png ${png.length} bytes`);
