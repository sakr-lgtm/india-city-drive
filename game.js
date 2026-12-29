const $ = (id) => document.getElementById(id),
  ctx = $("view").getContext("2d"),
  miniCtx = $("mini").getContext("2d"),
  maps = JSON.parse($("osm").textContent),
  cities = ["Gandhinagar", "Kanpur", "Sultanpur"],
  centres = ["Sector 21 Market", "Phool Bagh Park", "Chowk Ghanta Ghar"],
  { sin, cos, atan2, hypot, min, max, abs, PI, round, floor } = Math,
  clamp = (v, l, h) => max(l, min(h, v)),
  rand = (n) => {
    let v = sin(n * 73.1 + 3) * 21524;
    return v - floor(v);
  },
  dist = (a, b) => hypot(a.x - b.x, a.z - b.z),
  angle = (a, b) => atan2(b.x - a.x, a.z - b.z),
  wrap = (a) => atan2(sin(a), cos(a)),
  pos = (p, d, l = 0) => ({
    x: p.x + sin(p.a) * d + cos(p.a) * l,
    z: p.z - cos(p.a) * d + sin(p.a) * l,
    a: p.a,
  });
let city = 0,
  m,
  roads,
  nodes,
  grid,
  spawn,
  missions,
  mode = 0,
  route = [],
  dest,
  player,
  active = false,
  running = false,
  mapOpen = false,
  graph,
  conf,
  keys = {},
  parked = [],
  bots = [],
  time = 0,
  cash,
  condition,
  lastMsg,
  signalList = [],
  stats = {},
  three = false,
  atlasZoom = 1,
  atlasX = 0,
  atlasZ = 0;
let W,
  H,
  dpr,
  canvas = $("view");
const saved = () => {
  try {
    return JSON.parse(localStorage.inddrive2 || "{}");
  } catch {
    return {};
  }
};
stats = saved();
function resize() {
  W = innerWidth;
  H = innerHeight;
  dpr = min(2, devicePixelRatio);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  if (renderer) {
    renderer.setSize(W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
  }
  if (!active || mapOpen) preview();
}
function point(r, t, l = 0) {
  return pos(r, r.len * t, l);
}
function near(x, z, range = 1) {
  let out = new Set();
  for (let i = floor(x / 80) - range; i <= floor(x / 80) + range; i++)
    for (let j = floor(z / 80) - range; j <= floor(z / 80) + range; j++)
      for (let r of grid.get(i * 100 + j) || []) out.add(r);
  return out;
}
function project(p, r) {
  let dx = p.x - r.x,
    dz = p.z - r.z,
    t = clamp((dx * r.dx + dz * r.dz) / (r.len * r.len), 0, 1),
    l = dx * cos(r.a) + dz * sin(r.a);
  return { r, t, l, d: hypot(dx - t * r.dx, dz - t * r.dz) };
}
function closest(p, set = near(p.x, p.z)) {
  let best = { d: Infinity };
  for (let r of set) {
    let q = project(p, r);
    if (q.d < best.d) best = q;
  }
  return best;
}
function network() {
  m = maps[city];
  nodes = [];
  grid = new Map();
  let lookup = new Map();
  function node(x, z) {
    let k = x + "," + z;
    if (!lookup.has(k)) {
      let n = { x, z, e: [], adj: [], id: nodes.length };
      nodes.push(n);
      lookup.set(k, n);
    }
    return lookup.get(k);
  }
  roads = m.roads.map(([x, z, u, v, w, n, o], i) => {
    let a = node(x, z),
      b = node(u, v),
      r = {
        x,
        z,
        dx: u - x,
        dz: v - z,
        s: a,
        b,
        w,
        o,
        name: m.names[n],
        a: angle(a, b),
        len: dist(a, b),
        i,
      };
    a.e.push([b, r]);
    if (!o) b.e.push([a, r]);
    a.adj.push(r);
    b.adj.push(r);
    for (let j = floor(min(x, u) / 80); j <= floor(max(x, u) / 80); j++)
      for (let k = floor(min(z, v) / 80); k <= floor(max(z, v) / 80); k++) {
        let id = j * 100 + k;
        if (!grid.has(id)) grid.set(id, []);
        grid.get(id).push(r);
      }
    return r;
  });
  let r = roads
    .filter((r) => r.w >= 9 && r.len > 80 && hypot(r.x, r.z) < 800)
    .sort((a, b) => b.len - a.len)[0];
  spawn = { ...point(r, 0.14, r.o ? 0 : -r.w * 0.2), r };
  graph = paths(r.b);
  let targets = m.places
    .map(([x, z, name, type]) => {
      let n,
        d = 161;
      for (let r of near(x, z, 2))
        for (let v of [r.s, r.b])
          if (graph.d[v.id] < Infinity && hypot(v.x - x, v.z - z) < d) {
            d = hypot(v.x - x, v.z - z);
            n = v;
          }
      return { n, d, name, type, len: n ? graph.d[n.id] : 0 };
    })
    .filter(
      (t) =>
        t.len > 120 &&
        !/platform|^trial$|^jak$/i.test(t.name) &&
        t.d < 160 &&
        t.name.length < 40,
    )
    .sort((a, b) => a.len - b.len);
  let used = new Set();
  targets = targets.filter((t) => {
    let n = t.n;
    while (graph.prev[n.id] && graph.prev[n.id] !== spawn.r.b)
      n = graph.prev[n.id];
    return n !== spawn.r.s;
  });
  function take(len) {
    let t =
      targets
        .filter((t) => !used.has(t.name))
        .sort((a, b) => abs(a.len - len) + a.d - abs(b.len - len) - b.d)[0] ||
      targets[0];
    used.add(t.name);
    return t;
  }
  missions = [
    "Free drive",
    "First cruise",
    "City explorer",
    "Find the car",
    "Park by the kerb",
    "Signal check",
    "Time trial",
    "Monsoon run",
    "Rush hour",
    "Heavy wheels",
    "Night watch",
    "Fog patrol",
    "Market pickup",
    "Safe delivery",
    "Cross town",
    "City master",
  ].map((title, i) => {
    let t = take(i ? i * 95 + 80 : 1250),
      park = [3, 4, 12, 15].includes(i),
      end = t.n,
      rr = end.adj
        .filter((a) => a.len > 20 && a.w >= 8 && (!a.o || a.b === end))
        .sort((a, b) => b.len - a.len)[0];
    if (park && !rr) {
      let options = roads.filter(
        (a) =>
          a.len > 42 &&
          a.w >= 9 &&
          graph.d[a.s.id] < Infinity &&
          graph.d[a.s.id] > 120,
      );
      rr = options.sort((a, b) => dist(a, end) - dist(b, end))[0];
    }
    if (park && !Number.isFinite(graph.d[rr.s.id]))
      rr = roads.find(
        (r) =>
          r.len > 44 &&
          r.w >= 9 &&
          graph.d[r.s.id] > 120 &&
          graph.d[r.s.id] < Infinity,
      );
    let target = park ? point(rr, 0.57, -rr.w * 0.5 + 1.3) : end;
    if (park) {
      end = rr.s;
      t = { ...t, name: dist(target, t.n) < 110 ? t.name : "Marked street" };
    }
    return { title, t, end, target, park, rr, find: i === 3 || i === 12 };
  });
  signalList = nodes
    .filter(
      (n) =>
        n.adj.length >= 3 &&
        n.adj.some((r) => r.w >= 9) &&
        (rand(n.id) < 0.47 ||
          m.signals.some(([x, z]) => hypot(x - n.x, z - n.z) < 15)),
    )
    .map((n) => ({ ...n, a: n.adj.slice().sort((a, b) => b.w - a.w)[0].a }));
}
function paths(start) {
  let d = new Float64Array(nodes.length).fill(Infinity),
    prev = [],
    queue = [start];
  d[start.id] = 0;
  for (let i = 0; i < queue.length; i++) {
    let n = queue[i];
    for (let [v, r] of n.e) {
      let cost = d[n.id] + r.len;
      if (d[v.id] > cost) {
        d[v.id] = cost;
        prev[v.id] = n;
        queue.push(v);
      }
    }
  }
  return { prev, d };
}
function makeRoute(root, g) {
  route = [];
  if (!mode) return;
  let n = dest.end;
  while (n && n !== root && route.length < nodes.length) {
    route.push(n);
    n = g.prev[n.id];
  }
  if (n) route.push(root);
  route.reverse();
  if (dest.park) route.push(dest.target);
}
let base = document.createElement("canvas"),
  B = base.getContext("2d");
function poly(c, p) {
  c.beginPath();
  for (let j = 1; j < p.length; j += 2) c.lineTo(p[j], p[j + 1]);
  c.closePath();
  c.fill();
}
function drawBase() {
  base.width = base.height = 2600;
  B.setTransform(0.65, 0, 0, 0.65, 1300, 1300);
  B.fillStyle = "#111e30";
  B.fillRect(-2000, -2000, 4000, 4000);
  for (let p of m.areas) {
    B.fillStyle = p[0] ? "#18466b" : "#14403e";
    poly(B, p);
  }
  B.fillStyle = "#213348";
  for (let p of m.build) poly(B, p);
  B.lineCap = "round";
  for (let t of [0, 1, 2, 3]) {
    B.beginPath();
    for (let r of roads)
      if ((r.w < 7 ? 0 : r.w < 9 ? 1 : r.w < 12 ? 2 : 3) === t) {
        B.moveTo(r.x, r.z);
        B.lineTo(r.b.x, r.b.z);
      }
    B.strokeStyle = ["#2a3b51", "#354b63", "#516781", "#71859a"][t];
    B.lineWidth = [3, 5, 8, 10][t];
    B.stroke();
  }
}
function carIcon(c, x, y, a, size, color) {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.fillStyle = color;
  c.strokeStyle = "#0a1220";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(0, -size);
  c.lineTo(size * 0.72, size * 0.8);
  c.lineTo(0, size * 0.49);
  c.lineTo(-size * 0.72, size * 0.8);
  c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}
function chart(c, w, h, k, x, z, cx, cy, a = 0, full = false) {
  c.fillStyle = "#0c1625";
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(cx, cy);
  c.rotate(-a);
  c.scale(k, k);
  c.translate(-x, -z);
  c.drawImage(base, -2000, -2000, 4000, 4000);
  if (mode) {
    c.beginPath();
    c.moveTo(player.x, player.z);
    for (let n of route) c.lineTo(n.x, n.z);
    c.strokeStyle = "#c4fc56";
    c.lineWidth = (full ? 5 : 8) / k;
    c.lineJoin = "round";
    c.shadowColor = "#baf83a77";
    c.shadowBlur = 10;
    c.stroke();
    c.shadowBlur = 0;
  }
  c.restore();
  let project2 = (x1, y1) => [
    cx + ((x1 - x) * cos(a) + (y1 - z) * sin(a)) * k,
    cy + ((y1 - z) * cos(a) - (x1 - x) * sin(a)) * k,
  ];
  let [px, pz] = project2(player.x, player.z),
    [tx, tz] = project2(dest.target.x, dest.target.z);
  if (full) {
    if (mapOpen && atlasZoom > 1.4) {
      c.font = "bold 13px Arial";
      c.fillStyle = "#c3dded";
      c.textAlign = "center";
      let seen = new Set();
      for (let r of roads)
        if (r.name && r.len * k > 75 && !seen.has(r.name)) {
          let [u, v] = project2(r.x + r.dx / 2, r.z + r.dz / 2);
          if (u < 0 || v < 0 || u > w || v > h) continue;
          c.save();
          c.translate(u, v);
          c.rotate(Math.atan(r.dz / r.dx));
          c.strokeStyle = "#15283e";
          c.lineWidth = 3;
          c.strokeText(r.name, 0, -5);
          c.fillText(r.name, 0, -5);
          c.restore();
          seen.add(r.name);
        }
    }
    let boxes = [
      [px - 22, pz - 22, px + 22, pz + 22],
      [tx - 24, tz - 41, tx + 24, tz + 20],
    ];
    let list = mapOpen
      ? m.places.slice().sort((a, b) => (b[3] == "shop") - (a[3] == "shop"))
      : m.places.filter((p) => p[2].length < 26);
    c.font = "bold 14px Arial";
    c.textAlign = "left";
    for (let [u, v, n, t] of list) {
      let [i, j] = project2(u, v),
        e = c.measureText(n).width + 21;
      if (
        (!mapOpen && j < 130 && i + e > w - 340) ||
        i < 0 ||
        i + e > w ||
        j < 40 ||
        j > h - 25 ||
        (!mapOpen && (W > 760 || W > H ? i < W * 0.43 : j > H * 0.32)) ||
        boxes.some((b) => i < b[2] && i + e > b[0] && j < b[3] && j > b[1])
      )
        continue;
      boxes.push([
        i - 30,
        j - (mapOpen ? 28 : 52),
        i + e + 30,
        j + (mapOpen ? 28 : 52),
      ]);
      c.fillStyle = t == "shop" ? "#ffc070" : "#7bdcc7";
      c.beginPath();
      c.arc(i, j, 4, 0, 7);
      c.fill();
      c.strokeStyle = "#0d192a";
      c.lineWidth = 5;
      c.strokeText(n, i + 10, j + 5);
      c.fillStyle = "#e3ecfa";
      c.fillText(n, i + 10, j + 5);
    }
  }
  if (mode) {
    c.fillStyle = "#ff7851";
    c.beginPath();
    c.arc(tx, tz - 13, 13, 0, 7);
    c.fill();
    c.beginPath();
    c.moveTo(tx - 11, tz - 6);
    c.lineTo(tx, tz + 6);
    c.lineTo(tx + 11, tz - 6);
    c.fill();
    c.fillStyle = "#111e30";
    c.beginPath();
    c.arc(tx, tz - 13, 5, 0, 7);
    c.fill();
  }
  c.fillStyle = "#3387ff55";
  c.beginPath();
  c.arc(px, pz, 23, 0, 7);
  c.fill();
  carIcon(c, px, pz, player.a - a, full ? 15 : 21, "#84dcff");
}
function preview() {
  if (!m || !player) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (mapOpen) {
    chart(
      ctx,
      W,
      H,
      (min(W, H) / 4100) * atlasZoom,
      atlasX,
      atlasZ,
      W / 2,
      H / 2,
      0,
      true,
    );
    return;
  }
  let portrait = W <= 760 && W < H,
    mid = mode ? dest.target : spawn,
    span = max(630, dist(spawn, mid)),
    k = min(W * (portrait ? 0.55 : 0.31), H * (portrait ? 0.22 : 0.56)) / span;
  chart(
    ctx,
    W,
    H,
    k,
    (spawn.x + mid.x) / 2,
    (spawn.z + mid.z) / 2,
    W * (portrait ? 0.48 : 0.69),
    H * (portrait ? 0.18 : 0.51),
    0,
    true,
  );
}
// Free drive has one avatar. Riding removes a car from the world until the next exit.
const fleet = ["Compact", "SUV", "Van", "Bus", "Pickup"],
  lengths = [4, 4.55, 5, 7, 5.1];
let walking = false,
  motor = true,
  ride = null,
  stride = 0,
  jumpY = 0,
  jumpV = 0,
  dirt = false,
  avatarParts,
  blocks = [],
  obstacles = [],
  woods = [],
  blockOrigin,
  tripKey,
  transitions = {},
  lastSave = 0,
  fuel = 100;
function modelForPlayer() {
  return walking ? pedestrian() : vehicle(ride?.color ?? 0xff592b, conf[0]);
}
function pedestrian() {
  let g = new THREE.Group();
  block(g, 0, 1.1, 0, 0.49, 0.65, 0.31, 0xf04c28);
  block(g, 0, 1.13, 0.18, 0.34, 0.41, 0.15, 0x1c364e);
  block(g, 0, 1.14, 0.262, 0.22, 0.05, 0.01, 0xa9fe56);
  block(g, 0, 1.61, 0, 0.34, 0.37, 0.32, 0xb97549);
  block(g, 0, 1.8, 0.01, 0.39, 0.14, 0.38, 0x182637);
  block(g, 0, 1.75, -0.22, 0.38, 0.05, 0.19, 0x182637);
  avatarParts = [];
  for (let j of [-1, 1]) {
    let leg = new THREE.Group(),
      arm = new THREE.Group();
    leg.position.set(0.136 * j, 0.81, 0);
    arm.position.set(0.322 * j, 1.37, 0);
    block(leg, 0, -0.365, 0, 0.21, 0.72, 0.245, 0x193147);
    block(leg, 0, -0.735, -0.045, 0.23, 0.14, 0.34, 0xfff3dc);
    block(arm, 0, -0.155, 0, 0.155, 0.35, 0.22, 0xf04c28);
    block(arm, 0, -0.47, 0, 0.133, 0.32, 0.16, 0xb97549);
    g.add(leg, arm);
    avatarParts.push(leg, arm);
  }
  return g;
}
function refreshActor() {
  carAnchor = null;
  turn = brakeHold = jumpV = jumpY = 0;
  camA = player.a;
  ox = Infinity;
  if (scene) {
    dispose(playerModel);
    playerModel = modelForPlayer();
    scene.add(playerModel);
  }
  keys = {};
  syncButtons();
}
function syncButtons() {
  $("walkPerks").hidden = !walking;
  $("pedal").textContent = walking ? "Walk" : "Drive";
  $("brake").innerHTML = walking ? "Back" : "Brake<br>Rev";
  $("actions").hidden = !!mode;
  $("engine").hidden = walking;
  $("engine").textContent = motor ? "Engine off" : "Start engine";
}
function plate(n) {
  return ["GJ 18", "UP 78", "UP 44"][city] + " · " + String(1000 + (n % 9000));
}
function setupFree() {
  walking = !mode;
  ride = null;
  motor = !walking;
  jumpV = jumpY = stride = 0;
  dirt = false;
  blockOrigin = null;
  fuel = 100;
  lastSave = 0;
  transitions = {};
  if (walking) {
    let r = spawn.r,
      first = conf[0];
    parked = parked.filter((p) => dist(p, spawn) > 49);
    for (let i = 0; i < 5; i++) {
      let type = (first + i) % 5,
        p = point(r, 0.14 + (i * 9) / r.len, -r.w / 2 + 1.08);
      parked.unshift({
        ...p,
        type,
        color: [0xfb5925, 0x37b8bb, 0xf1c761, 0x477edd, 0xe9ecef][i],
        fuel: 100 - i * 9,
        hp: condition,
      });
    }
    parked.forEach((v, i) => {
      v.id = i;
      v.fuel ??= 40 + floor(60 * rand(i));
      v.hp ??= condition;
    });
    player = { ...point(r, 0.14, -r.w / 2 + 3.48), v: 0 };
    safe = { ...player };
    tripKey = "realstreets-v2-" + city + "-" + conf.join(".");
    staticScene();
  }
  syncButtons();
}
function remember() {
  if (!active || mode || !tripKey) return;
  if (ride)
    transitions[ride.id] = {
      ...ride,
      x: player.x,
      z: player.z,
      a: player.a,
      hp: condition,
      fuel,
    };
  try {
    localStorage.setItem(
      tripKey,
      JSON.stringify({
        x: player.x,
        z: player.z,
        a: player.a,
        car: ride?.id ?? null,
        transitions,
        cash,
        time,
      }),
    );
    return true;
  } catch {
    return false;
  }
}
function loadTrip() {
  let record;
  try {
    record = JSON.parse(localStorage.getItem(tripKey));
  } catch {}
  if (!record) return;
  transitions = record.transitions;
  parked = parked.map((v) => transitions[v.id] || v);
  player = { x: record.x, z: record.z, a: record.a, v: 0 };
  time = record.time;
  cash = record.cash;
  lastSave = time;
  ride = parked.find((p) => p.id === record.car);
  if (ride) {
    parked.splice(parked.indexOf(ride), 1);
    conf[0] = ride.type;
    walking = false;
    motor = false;
    condition = ride.hp;
    fuel = ride.fuel;
  }
  safe = { ...player };
  carAnchor = null;
  camA = player.a;
  syncButtons();
}
function resumeLink() {
  let key = "realstreets-v2-" + city + "-" + getConf().join(".");
  $("continue").hidden = true;
  try {
    if (!mode && localStorage.getItem(key)) $("continue").hidden = false;
  } catch {}
}
function nearestCar() {
  let found = null,
    best = 4.8;
  for (let v of carAnchor ? localCars : parked) {
    let d = dist(player, v);
    if (d < best) {
      found = v;
      best = d;
    }
  }
  return found;
}
function intersects(p, v, w = 0.32) {
  let dx = p.x - v.x,
    dz = p.z - v.z;
  return (
    abs(dx * cos(v.a) + dz * sin(v.a)) < (v.type == 3 ? 1.13 : 0.96) + w &&
    abs(dx * sin(v.a) - dz * cos(v.a)) < lengths[v.type] / 2 + w
  );
}
function interact() {
  if (!running || mode || jumpY > 0) return;
  if (walking) {
    let v = nearestCar();
    if (!v) {
      tell("Walk closer to a parked vehicle");
      return;
    }
    ride = v;
    parked.splice(parked.indexOf(v), 1);
    walking = false;
    motor = false;
    conf[0] = v.type;
    condition = v.hp;
    fuel = v.fuel;
    player = { x: v.x, z: v.z, a: v.a, v: 0 };
    safe = { ...player };
    refreshActor();
    tell("Start the engine with K or tap Start engine", 2.5);
  } else {
    if (abs(player.v) > 0.25) {
      tell("Stop before getting out");
      return;
    }
    let p = [
      pos(player, 0, 2),
      pos(player, 0, -2),
      pos(player, -lengths[ride.type] / 2 - 1),
      pos(player, lengths[ride.type] / 2 + 1),
    ].find(
      (q) => !blocked(q) && ![...parked, ...bots].some((v) => intersects(q, v)),
    );
    if (!p) {
      tell("Move to a clearer spot");
      return;
    }
    Object.assign(ride, {
      x: player.x,
      z: player.z,
      a: player.a,
      hp: condition,
      fuel,
    });
    parked.push(ride);
    transitions[ride.id] = ride;
    ride = null;
    walking = true;
    motor = false;
    player = { ...p, v: 0 };
    safe = { ...player };
    refreshActor();
    tell("Parked · Walk up to another vehicle");
  }
  remember();
  draw();
}
function ignition() {
  if (!running || mode || walking) return;
  if (abs(player.v) > 0.25) {
    tell("Stop before turning off the engine");
    return;
  }
  if (fuel <= 0 || condition <= 0) {
    tell("Press Reset for recovery");
    return;
  }
  motor = !motor;
  syncButtons();
  tell(motor ? "Engine running" : "Engine off", 1.1);
  draw();
}
function jump() {
  if (walking && running && jumpY === 0) jumpV = 4.5;
}
function walk(dt, steer, forward, back) {
  let run = keys.Shift || keys.run;
  player.a += steer * dt * 2.25;
  camA += wrap(player.a - camA) * min(1, dt * 12);
  let v = (forward ? 1 : back ? -1 : 0) * (run ? 5.8 : 2.8),
    p = pos(player, dt * v);
  jumpV -= dt * 11;
  jumpY = max(0, jumpY + jumpV * dt);
  if (!jumpY) jumpV = 0;
  if (!carAnchor || dist(player, carAnchor) > 30) {
    carAnchor = { ...player };
    localCars = parked.filter((p) => dist(p, player) < 65);
  }
  if (
    blocked(p) ||
    [...localCars, ...bots].some(
      (o) => intersects(p, o) && dist(o, p) < dist(o, player),
    )
  )
    v = 0;
  else Object.assign(player, p);
  player.v = v;
  stride += abs(v) * dt * 2.8;
}
function inside({ x, z }, p) {
  let yes = false;
  for (let i = 1, j = p.length - 2; i < p.length; j = i, i += 2)
    if (
      p[i + 1] > z != p[j + 1] > z &&
      x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]
    )
      yes = !yes;
  return yes;
}
// Generate scenery once per city, shared between collision, overhead and chase views.
function staticScene() {
  blocks = m.build.concat(m.areas.filter((p) => p[0] === 1)).map((p) => {
    let lx = Infinity,
      hx = -Infinity,
      lz = Infinity,
      hz = -Infinity;
    for (let i = 1; i < p.length; i += 2) {
      lx = min(lx, p[i]);
      hx = max(hx, p[i]);
      lz = min(lz, p[i + 1]);
      hz = max(hz, p[i + 1]);
    }
    return { p, lx, hx, lz, hz };
  });
  woods = [];
  let used = new Set();
  for (let r of roads)
    if (r.len > 14)
      for (let d = 7; d < r.len - 6; d += 22)
        for (let side of [-1, 1]) {
          let p = point(r, d / r.len, side * (r.w / 2 + 2.7)),
            q = point(r, d / r.len, side * (r.w / 2 + 10)),
            { x, z } = q;
          if (
            rand(r.i + d + side) < (city ? 0.36 : 0.72) &&
            closest(p, near(p.x, p.z, 0)).d > r.w / 2 + 1.1
          ) {
            woods.push(p);
            blocks.push({
              lx: p.x - 0.36,
              hx: p.x + 0.36,
              lz: p.z - 0.36,
              hz: p.z + 0.36,
              trunk: true,
            });
          }
          let bin = floor(x / 14) + "-" + floor(z / 14);
          if (
            !used.has(bin) &&
            (city || rand(r.i + d) < 0.18) &&
            closest(q, near(x, z, 0)).d > 10 &&
            !m.areas.some((a) => inside(q, a))
          ) {
            used.add(bin);
            blocks.push({
              fake: true,
              p: [0, x - 4, z - 4, x + 4, z - 4, x + 4, z + 4, x - 4, z + 4],
              lx: x - 4,
              hx: x + 4,
              lz: z - 4,
              hz: z + 4,
              height: 3.4 * (1 + floor(rand(r.i + d) * 4)),
              i: r.i,
            });
          }
        }
}
function blocked(p) {
  if (max(abs(p.x), abs(p.z)) > 1997) return true;
  if (!blockOrigin || dist(p, blockOrigin) > 35) {
    blockOrigin = { ...p };
    obstacles = blocks.filter(
      (b) =>
        b.lx < p.x + 50 &&
        b.hx > p.x - 50 &&
        b.lz < p.z + 50 &&
        b.hz > p.z - 50,
    );
  }
  return obstacles.some(
    (b) =>
      p.x >= b.lx &&
      p.x <= b.hx &&
      p.z >= b.lz &&
      p.z <= b.hz &&
      (b.trunk || inside(p, b.p)),
  );
}
function footHUD() {
  if (mode) return;
  if (time - lastSave >= 5) {
    remember();
    lastSave = time;
  }
  let v = walking ? nearestCar() : ride;
  $("swap").hidden = !v;
  $("swap").textContent = walking
    ? "Enter " + (v ? fleet[v.type] : "")
    : "Exit vehicle";
  $("goal").textContent =
    cities[city] + " · " + (walking ? "On foot" : fleet[ride.type]);
  $("info").textContent = walking
    ? v
      ? plate(v.id) +
        " · " +
        v.hp.toFixed(0) +
        "% health · " +
        round(v.fuel) +
        "% fuel"
      : "Find a parked vehicle"
    : "Health " +
      round(condition) +
      "% · Fuel " +
      round(fuel) +
      "% · ₹" +
      cash +
      (signalAhead() ? " · Red light" : "");
  if (walking)
    $("speed").textContent =
      (keys.Shift || keys.run ? "Run" : "Walk") +
      " · " +
      round(abs(player.v) * 3.6) +
      " km/h";
  else if (!motor) $("speed").textContent = "Engine off";
  else if (dirt)
    $("speed").textContent =
      "Off road · " + round(abs(player.v) * 3.6) + " km/h";
}
function signalAhead() {
  return (
    conf[8] &&
    signalList.some(
      (n) =>
        dist(player, n) < 38 &&
        dist(player, n) > 6 &&
        abs(wrap(angle(player, n) - player.a)) < 0.46 &&
        red(n, player.a),
    )
  );
}
function topWalker(c) {
  c.save();
  c.translate(player.x, player.z);
  c.rotate(player.a);
  c.fillStyle = "#0a131973";
  c.beginPath();
  c.ellipse(0, 0.1, 0.62, 0.49, 0, 0, 7);
  c.fill();
  c.scale(1.2 + jumpY * 0.3, 1.2 + jumpY * 0.3);
  c.strokeStyle = "#befb57";
  c.lineWidth = 0.085;
  c.beginPath();
  c.arc(0, 0, 0.76, 0, 7);
  c.stroke();
  for (let j of [-1, 1]) {
    c.fillStyle = "#ffecdc";
    c.fillRect(
      j * 0.19 - 0.1,
      (player.v ? sin(stride) * j * 0.34 : 0) - 0.18,
      0.2,
      0.38,
    );
  }
  c.fillStyle = "#ff703b";
  c.fillRect(-0.44, -0.2, 0.88, 0.44);
  c.fillStyle = "#102138";
  c.beginPath();
  c.arc(0, 0, 0.24, 0, 7);
  c.fill();
  c.fillRect(-0.19, -0.33, 0.38, 0.23);
  c.fillStyle = "#c1fc57";
  c.beginPath();
  c.moveTo(0, -1.15);
  c.lineTo(-0.18, -0.8);
  c.lineTo(0.18, -0.8);
  c.fill();
  c.restore();
}

function choose() {
  mode = +$("mode").value;
  dest = missions[mode];
  player = { ...spawn, v: 0 };
  makeRoute(spawn.r.b, graph);
  $("brief").textContent = mode
    ? (dest.find
        ? "Stop next to the yellow car"
        : dest.park
          ? "Park inside the green bay"
          : "Follow the green route") +
      " near " +
      dest.t.name +
      " · " +
      round(
        graph.d[dest.end.id] +
          spawn.r.len * 0.86 +
          (dest.park ? dest.rr.len * 0.57 : 0),
      ) +
      " m"
    : "Start on foot. Walk to a parked vehicle, enter it and start the engine. Switch vehicles whenever you stop.";
  $("start").textContent = mode ? "Start stage" : "Start free drive";
  resumeLink();
  preview();
}
function selectCity(i) {
  city = i;
  network();
  drawBase();
  $("area").textContent = centres[i];
  $("region").textContent = i ? "Uttar Pradesh" : "Gujarat";
  [...$("cities").children].forEach((b, j) =>
    b.classList.toggle("on", j === i),
  );
  $("mode").replaceChildren(
    ...missions.map(
      (v, j) =>
        new Option(
          (j ? String(j).padStart(2, "0") + "  ·  " : "") +
            v.title +
            " " +
            "★".repeat(stats[city + "-" + j] || 0),
          j,
        ),
    ),
  );
  $("mode").value = mode;
  choose();
}
const fields = [
  ["First vehicle", "Compact", "SUV", "Van", "Bus", "Pickup"],
  ["Top speed", "50 km/h", "80 km/h", "120 km/h", "160 km/h"],
  ["Traffic", "Off", "Light", "Normal", "Heavy"],
  ["Parked vehicles", "Off", "Sparse", "Normal", "Dense"],
  ["Weather", "Clear", "Rain", "Fog", "Night"],
  ["Starting condition", "100%", "75%", "50%", "25%"],
  ["Time limit", "Unlimited", "Relaxed", "Standard", "Short"],
  ["Fines", "Off", "Normal", "Double"],
  ["Signals", "Off", "On"],
  ["Damage", "Off", "Light", "Normal", "Severe"],
  ["Speed limit", "30 km/h", "50 km/h", "70 km/h"],
  ["Steering", "Assisted", "Manual"],
];
function preset(i) {
  return [
    [0, 1, 1, 2, 0, 0, 0, 1, 1, 1, 1, 0],
    [1, 2, 2, 2, 0, 0, 2, 1, 1, 2, 1, 0],
    [2, 3, 3, 3, 1, 1, 3, 2, 1, 3, 0, 1],
  ][i].slice();
}
let custom = preset(0);
function getConf() {
  let i = $("diff").selectedIndex;
  if (i == 3) return custom.slice();
  let a = preset(i);
  if (mode == 0) a[6] = 0;
  if (mode == 6 || mode == 15) a[6] = i + 1;
  if (mode == 7 || mode == 15) a[4] = 1;
  if (mode == 8 || mode == 15) a[2] = 3;
  if (mode == 9) a[0] = 3;
  if (mode == 10) a[4] = 3;
  if (mode == 11) a[4] = 2;
  if (mode == 13) a[5] = 2;
  return a;
}
function popup(title, html, buttons) {
  $("popup").hidden = false;
  $("card").innerHTML = "<h2>" + title + "</h2>" + html;
  let div = document.createElement("div");
  div.className = "row";
  for (let [i, [s, f]] of buttons.entries()) {
    let b = document.createElement("button");
    b.textContent = s;
    if (!i) b.className = "primary";
    b.onclick = () => {
      $("popup").hidden = true;
      f?.();
    };
    div.append(b);
  }
  $("card").append(div);
}
$("setup").onclick = () => {
  let c = getConf();
  popup(
    "Drive settings",
    "<div class=grid>" +
      fields
        .map(
          ([n, ...opts], j) =>
            "<label>" +
            n +
            "<select>" +
            opts
              .map(
                (o, i) =>
                  "<option " +
                  (c[j] == i ? "selected" : "") +
                  ">" +
                  o +
                  "</option>",
              )
              .join("") +
            "</select></label>",
        )
        .join("") +
      "</div>",
    [
      [
        "Apply",
        () => {
          custom = [...$("card").querySelectorAll("select")].map(
            (e) => e.selectedIndex,
          );
          $("diff").selectedIndex = 3;
          resumeLink();
        },
      ],
      ["Cancel"],
    ],
  );
};
$("guide").onclick = () =>
  popup(
    "How to drive",
    "<p class=sub>In Free Drive, use W/S to walk and A/D to turn. Hold Shift to run, Space to jump. F enters or exits a stopped vehicle. K starts or stops its engine. On mobile use the matching buttons. Select the same city and settings to continue a saved drive.</p><p class=sub>Use WASD or arrow keys to drive. On a phone, hold Drive and steer with your other thumb. Brake to stop, then hold to reverse. Press Space for a quick stop.</p><p class=sub>Keep left and follow the green route. Assisted steering helps you follow bends. Use Reset to return to a clear spot. Switch to 2D for tight corners or parking. Tap the mini-map to explore.</p><p class=sub>Stop at red lights. Speeding, wrong-way driving, collisions and leaving the road in stages cost virtual rupees. In Free Drive you can cross open land. Finish a stage for one star, keep at least 75% condition for another and avoid fines for the third. Custom settings override stage conditions.</p>",
    [["Got it"]],
  );
function download(content, file) {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([content], {
      type: file.endsWith("html") ? "text/html" : "application/json",
    }),
  );
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const clean = "<!doctype html>" + document.documentElement.outerHTML;
$("offline").onclick = () => download(clean, "India-City-Drive.html");
$("about").onclick = () => {
  let play = running;
  stop();
  popup(
    "About the maps",
    '<p class=sub>Road lines, building footprints and place names are from a one-time OpenStreetMap extract. Map coverage varies. Heights, street widths, traffic, signals and scenery are simulated. These maps are for play only.</p><p class=sub>© <a target=_blank href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Modified map database under <a target=_blank href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>. Coordinates in metres east and south of each centre. Shop names show mapped locations, not verified storefronts.</p>',
    [
      [
        "Close",
        () => {
          if (play) resume();
        },
      ],
      [
        "Map JSON",
        () => {
          download(JSON.stringify(maps), "City-Maps-ODbL.json");
          if (play) resume();
        },
      ],
    ],
  );
};
let renderer,
  camera,
  scene,
  ground,
  g2,
  tex,
  sky,
  world,
  models,
  tiles = [],
  playerModel,
  markers = [],
  lights = [],
  rain,
  ox,
  oz,
  camA = 0,
  buildingMat;
const paints = [
  0xf9f6eb, 0x326fc0, 0xfc7649, 0x18beaa, 0xa2afbc, 0x672e59, 0xecb73a,
];
// A locally generated panoramic environment supplies sky and city reflections.
let studioTarget;
function getStudioEnvironment() {
  if(studioTarget) return studioTarget.texture;
  const c=document.createElement("canvas"); c.width=1024;c.height=512;
  const b=c.getContext("2d");
  let g=b.createLinearGradient(0,0,0,512);
  for(let [t,v] of [[0,"#2363ad"],[.36,"#9dc7ef"],[.49,"#edf5ff"],[.52,"#a5b2ba"],[.67,"#535c63"],[1,"#242932"]])g.addColorStop(t,v);
  b.fillStyle=g;b.fillRect(0,0,1024,512);
  for(let i=0;i<110;i++){
    let x=rand(i*3)*1024,y=55+rand(i*3+1)*165;
    b.fillStyle="rgba(255,255,255,0.18)";
    b.beginPath();b.ellipse(x,y,12+rand(i+900)*60,2+rand(i+300)*8,0,0,7);b.fill();
  }
  for(let x=0,i=0;x<1024;i++){
    let w=8+rand(i+234)*30,h=8+rand(i+98)*45;
    b.fillStyle=i%2?"#728698":"#8799a9";b.fillRect(x,267-h,w,h);x+=w+2;
  }
  let sun=b.createRadialGradient(720,125,1,720,125,70);
  sun.addColorStop(0,"#ffffff");sun.addColorStop(.14,"#fff6dd");sun.addColorStop(1,"rgba(255,255,255,0)");
  b.fillStyle=sun;b.fillRect(650,55,140,140);
  const tex=new THREE.CanvasTexture(c);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.mapping=THREE.EquirectangularReflectionMapping;
  const pmrem=new THREE.PMREMGenerator(renderer);
  studioTarget=pmrem.fromEquirectangular(tex);
  tex.dispose();pmrem.dispose();
  return studioTarget.texture;
}
function init3() {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.pointerEvents = "none";
    document.body.insertBefore(renderer.domElement, canvas);
    renderer.setPixelRatio(min(devicePixelRatio, 1.5));
    camera = new THREE.PerspectiveCamera(63, W / H, 0.15, 440);
    renderer.setSize(W, H);
  }
  renderer.domElement.hidden = false;
  scene = new THREE.Scene();
  try { scene.environment = getStudioEnvironment(); } catch (e) { console.warn("Environment reflections unavailable", e); }
  let night = conf[4] == 3;
  sky = [0xadddfa, 0x8eacbd, 0xc1ced2, 0x112345][conf[4]];
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.Fog(
    sky,
    conf[4] == 2 ? 6 : 45,
    [220, 146, 67, 135][conf[4]],
  );
  scene.add(new THREE.HemisphereLight(0xfffaff, 0xbfc6de, night ? 0.85 : 2.0));
  let sun = new THREE.DirectionalLight(0xfff1c9, night ? 0.5 : 1.85);
  sun.position.set(80, 120, 55);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024,1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -50;
  sun.shadow.camera.right = sun.shadow.camera.top = 50;
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  let g = document.createElement("canvas");
  g.width = g.height = 1536;
  g2 = g.getContext("2d");
  tex = new THREE.CanvasTexture(g);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  ground = new THREE.Mesh(
    new THREE.PlaneGeometry(512, 512),
    new THREE.MeshBasicMaterial({
      map: tex,
      color: night ? 0x687389 : 0xffffff,
    }),
  );
  ground.rotation.x = -PI / 2;
  scene.add(ground);
  models = new THREE.Group();
  scene.add(models);
  playerModel = modelForPlayer();
  scene.add(playerModel);
  ox = oz = Infinity;
  camA = player.a;
  if (conf[4] == 1) {
    let arr = [];
    for (let i = 0; i < 800; i++) {
      let x = rand(i) * 42 - 21,
        y = rand(i + 950) * 24,
        z = rand(i + 1801) * 42 - 21;
      arr.push(x, y, z, x - 0.09, y - 0.54, z);
    }
    rain = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute(
        "position",
        new THREE.Float32BufferAttribute(arr, 3),
      ),
      new THREE.LineBasicMaterial({
        color: 0xe3f4ff,
        transparent: true,
        opacity: 0.54,
      }),
    );
    scene.add(rain);
  }
}
function block(group, x, y, z, w, h, l, color, lit = false) {
  let o = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, l),
    lit
      ? new THREE.MeshBasicMaterial({ color })
      : new THREE.MeshLambertMaterial({ color }),
  );
  o.position.set(x, y, z);
  group.add(o);
  return o;
}
function vehicle(color, type) {
  const car = new THREE.Group(),
    L = lengths[type] / 2,
    W = type === 3 ? 1.12 : 0.94,
    H = [1.45, 1.78, 2.14, 2.9, 1.81][type],
    belt = [0.86, 1.02, 1.04, 1.25, 1][type];
  const paint = new THREE.Color(color),
    glass = 0x18334a,
    black = 0x141921,
    chrome = 0xb6c3ca;
  let vertices = [],
    colors = [];
  function tri(a, b, c, col) {
    vertices.push(...a, ...b, ...c);
    let rgb = new THREE.Color(col);
    for (let i = 0; i < 3; i++) colors.push(rgb.r, rgb.g, rgb.b);
  }
  function quad(a, b, c, d, col) {
    tri(a, b, c, col);
    tri(c, d, a, col);
  }
  function shell(rings) {
    let last;
    for (let [y, w, front, rear, cut, col] of rings) {
      let x = W * w,
        f = front * L,
        r = rear * L;
      let row = [
        [-x + cut, y, f],
        [x - cut, y, f],
        [x, y, f + cut],
        [x, y, r - cut],
        [x - cut, y, r],
        [-x + cut, y, r],
        [-x, y, r - cut],
        [-x, y, f + cut],
      ];
      if (last)
        for (let j = 0; j < 8; j++) {
          let n = (j + 1) % 8;
          quad(last[j], last[n], row[n], row[j], col);
        }
      last = row;
    }
    for (let j = 1; j < 7; j++) tri(last[0], last[j], last[j + 1], color);
  }
  shell([
    [0.16, 0.87, -0.94, 0.94, 0.18],
    [0.29, 0.99, -1, 1, 0.16, black],
    [0.36, 1, -1, 1, 0.16, color],
    [belt - 0.16, 1, -0.99, 0.99, 0.22, color],
    [belt, 0.94, -0.88, 0.94, 0.24, color],
  ]);
  let [front, roof, tail, end] = [
    [-0.55, -0.21, 0.41, 0.81],
    [-0.57, -0.3, 0.66, 0.88],
    [-0.78, -0.58, 0.84, 0.92],
    [-0.94, -0.9, 0.87, 0.92],
    [-0.54, -0.24, 0.05, 0.12],
  ][type];
  shell([
    [belt, 0.934, front, end, 0.15],
    [H - 0.09, 0.81, roof, tail, 0.11, glass],
    [H, 0.78, roof + 0.025, tail - 0.025, 0.14, color],
  ]);
  for (let j of [-1, 1]) {
    for (let t of [0, 0.54, 1]) {
      let a = (front + (end - front) * t) * L,
        b = (roof + (tail - roof) * t) * L;
      let u = j * W * 0.94,
        v = j * W * 0.82;
      quad(
        [u, belt, a - 0.043],
        [u, belt, a + 0.043],
        [v, H - 0.08, b + 0.043],
        [v, H - 0.08, b - 0.043],
        t === 0.54 ? black : color,
      );
    }
    block(
      car,
      j * (W + 0.06),
      belt + 0.11,
      front * L + 0.27,
      0.26,
      0.13,
      0.17,
      color,
    );
    block(car, j * W, 0.29, 0, 0.045, 0.09, L * 1.16, black);
    block(car, j * W, belt - 0.13, 0.04, 0.04, 0.043, 0.24, chrome);
    for (let s of [-1, 1]) {
      let z = s * L * 0.628,
        R = type === 3 ? 0.46 : 0.362;
      function disc(x, r, d, col) {
        for (let i = 0; i < 20; i++) {
          let p = (i * PI) / 10,
            q = p + PI / 10;
          let v = (k, t) => [j * k, R + r * cos(t), z + r * sin(t)];
          quad(v(x, p), v(x, q), v(x - d, q), v(x - d, p), col);
          tri([j * x, R, z], v(x, p), v(x, q), col);
        }
      }
      disc(W + 0.035, R, 0.29, 0x101116);
      disc(W + 0.044, R * 0.69, 0.02, chrome);
      disc(W + 0.049, R * 0.59, 0.01, black);
      for (let i = 0; i < 7; i++) {
        let t = (i * PI * 2) / 7;
        function pt(r, a) {
          return [j * (W + 0.057), R + R * r * cos(a), z + R * r * sin(a)];
        }
        quad(
          pt(0.12, t),
          pt(0.12, t + 0.62),
          pt(0.65, t + 0.31),
          pt(0.65, t + 0.11),
          chrome,
        );
      }
      disc(W + 0.062, 0.066, 0.02, 0x75869a);
    }
    block(car, j * 0.56, belt - 0.22, -L, 0.48, 0.084, 0.064, 0xf0fcff, true);
    block(car, j * 0.53, belt - 0.21, L, 0.49, 0.13, 0.06, 0xa7081b, true);
    block(
      car,
      j * 0.53,
      belt - 0.18,
      L + 0.04,
      0.49,
      0.038,
      0.025,
      0xff4937,
      true,
    );
    block(car, j * 0.66, 0.226, L, 0.19, 0.088, 0.05, chrome);
  }
  block(car, 0, 0.5, -L, 0.84, 0.24, 0.045, black);
  block(car, 0, belt - 0.21, L, 1.48, 0.046, 0.04, 0xf82a24, true);
  block(car, 0, 0.475, L + 0.015, 0.48, 0.143, 0.025, 0xffe5ac, true);
  block(car, 0, 0.028, 0, W * 2 + 0.12, 0.016, 2 * L, 0x272d35);
  if (type === 4) {
    block(car, 0, belt + 0.014, L * 0.52, 1.53, 0.04, L * 0.71, black);
    for (let j = -3; j <= 3; j++)
      block(
        car,
        j * 0.19,
        belt + 0.04,
        L * 0.52,
        0.045,
        0.02,
        L * 0.69,
        0x414957,
      );
  } else block(car, 0, H + 0.025, tail * L, 1.53, 0.057, 0.19, color);
  let g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  car.add(
    new THREE.Mesh(
      g,
      new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        metalness: 0.68,
        roughness: 0.23,
        clearcoat: 1,
        clearcoatRoughness: 0.075,
      }),
    ),
  );
  car.traverse(o => { if(o.isMesh) {o.castShadow=true; o.receiveShadow=true;} });
  return car;
}
function overheadCar(c, type, color) {
  let l = lengths[type],
    h = l / 2;
  function rect(x, y, w, d, r, col) {
    c.fillStyle = col;
    c.beginPath();
    c.roundRect(x, y, w, d, r);
    c.fill();
  }
  let paint = "#" + color.toString(16).padStart(6, "0");
  let g = c.createLinearGradient(-1, 0, 1, 0);
  for (let [v, t] of [
    [0, "#121a2b"],
    [0.07, paint],
    [0.14, "#edf5ff"],
    [0.19, paint],
    [0.8, paint],
    [1, "#17202f"],
  ])
    g.addColorStop(v, t);
  rect(-0.92, -h + 0.17, 2.12, l + 0.11, 0.43, "#0a141e73");
  for (let j of [-1, 1])
    for (let q of [-1, 1])
      rect(j * 0.93 - 0.14, q * h * 0.64 - 0.37, 0.28, 0.74, 0.08, "#101521");
  rect(-1, -h, 2, l, 0.36, g);
  let top = [-0.58, -0.62, -0.79, -0.92, -0.55][type] * h,
    end = [0.76, 0.87, 0.91, 0.9, 0.11][type] * h;
  let glass = c.createLinearGradient(0, top, 0, end);
  glass.addColorStop(0, "#142535");
  glass.addColorStop(0.31, "#5782a1");
  glass.addColorStop(0.34, "#234054");
  glass.addColorStop(1, "#081420");
  rect(-0.88, top, 1.76, end - top, 0.26, glass);
  rect(-0.74, top + 0.62, 1.48, end - top - 1.09, 0.16, g);
  for (let j of [-1, 1]) {
    rect(j * 1.03 - 0.14, top + 0.29, 0.28, 0.16, 0.06, paint);
    rect(j * 0.56 - 0.23, -h + 0.09, 0.46, 0.135, 0.05, "#edfcff");
    rect(j * 0.56 - 0.23, h - 0.25, 0.46, 0.15, 0.04, "#ff302d");
    rect(j * 0.79 - 0.055, top + 0.85, 0.11, 0.11, 0.015, "#19202b");
  }
  if (type === 4)
    rect(-0.76, end + 0.08, 1.52, h - end - 0.31, 0.08, "#263341");
  rect(-0.32, -h + 0.015, 0.64, 0.11, 0.03, "#111823");
  rect(-0.24, h - 0.16, 0.48, 0.1, 0.02, "#ffe9ad");
}
function dispose(o) {
  if (!o) return;
  o.traverse((t) => {
    if (t.isInstancedMesh) t.dispose();
    t.geometry?.dispose();
    t.material?.map?.dispose();
    t.material?.dispose();
  });
  o.removeFromParent();
}
function sign(text, x, z, height) {
  let c = document.createElement("canvas");
  c.width = 512;
  c.height = 90;
  let b = c.getContext("2d");
  b.fillStyle = "#092037ef";
  b.fillRect(0, 0, 512, 90);
  b.fillStyle = "#cbff6d";
  b.fillRect(0, 82, 512, 8);
  b.fillStyle = "white";
  b.font = "bold 40px Arial";
  b.textAlign = "center";
  b.fillText(text, 256, 60, 482);
  let t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  let o = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: t, depthTest: false, fog: false }),
  );
  o.position.set(x, height, z);
  o.scale.set(11, 1.93, 1);
  o.renderOrder = 5;
  world.add(o);
  markers.push(o);
}
function rebuild() {
  ox = player.x;
  oz = player.z;
  dispose(world);
  world = new THREE.Group();
  scene.add(world);
  lights = [];
  markers = [];
  let c = g2;
  c.setTransform(3, 0, 0, 3, 768 - ox * 3, 768 - oz * 3);
  c.fillStyle = city ? "#ccbfa9" : "#99bc86";
  c.fillRect(ox - 256, oz - 256, 512, 512);
  for (let a of m.areas) {
    c.fillStyle = a[0] ? "#4caace" : "#79ac72";
    poly(c, a);
  }
  let sel = [...near(ox, oz, 4)];
  c.lineCap = "round";
  for (let pass of [0, 1, 2])
    for (let r of sel) {
      if (pass == 2 && (r.w < 8 || r.o)) continue;
      c.lineWidth = pass == 2 ? 0.21 : r.w + (pass ? 0 : 2);
      c.strokeStyle = pass == 2 ? "#e5e5ce" : pass ? "#505964" : "#d6d0bd";
      c.setLineDash(pass == 2 ? [3, 4] : []);
      c.beginPath();
      c.moveTo(r.x, r.z);
      c.lineTo(r.b.x, r.b.z);
      c.stroke();
    }
  c.setLineDash([]);
  // Surface aggregate and worn patches, anchored to the ground texture.
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = 0; i < 62000; i++) {
    c.fillStyle = i % 2 ? "#ffffff13" : "#060f201c";
    c.fillRect(rand(i * 2) * 1536, rand(i * 2 + 1) * 1536, 1.7, 1);
  }
  c.restore();
  let geo = [],
    cols = [],
    pal = [0xd8b295, 0xe1ceaa, 0xd8dad3, 0xf1e4cd, 0xdfae8c, 0x90b0bf];
  function tri(a, b, d, color) {
    geo.push(...a, ...b, ...d);
    let col = new THREE.Color(color);
    for (let j = 0; j < 3; j++) cols.push(col.r, col.g, col.b);
  }
  function house(p, h, i) {
    let pp = [],
      cc = pal[i % 6];
    for (let j = 1; j < p.length; j += 2)
      pp.push(new THREE.Vector2(p[j], p[j + 1]));
    for (let [a, b, d] of THREE.ShapeUtils.triangulateShape(pp, []))
      tri(...[d, b, a].map((n) => [pp[n].x, h, pp[n].y]), 0xeadfca);
    for (let j = 0; j < pp.length; j++) {
      let { x, y: z } = pp[j],
        { x: u, y: v } = pp[(j + 1) % pp.length],
        len = hypot(x - u, z - v);
      let face = (l, r, low, hi, color, o = 0) => {
        let f = (t, b) => [
            x + (u - x) * t + (v - z) * o,
            b,
            z + (v - z) * t - (u - x) * o,
          ],
          a = f(l, low),
          b = f(l, hi),
          d = f(r, hi),
          e = f(r, low);
        tri(a, b, d, color);
        tri(a, d, e, color);
      };
      face(0, 1, 0, h, cc);
      if (len > 3 && hypot(x - ox, z - oz) < 120)
        for (let f = 1.2; f < h - 1; f += 3.4)
          for (let s = 0.8; s < len - 1.6; s += 3.6)
            for (let off of [-0.06, 0.06])
              face(
                s / len,
                (s + 1.55) / len,
                f,
                f + 1.25,
                conf[4] == 3 && rand(i + s + f) < 0.45 ? 0xffce69 : 0x395570,
                off / len,
              );
    }
  }
  let occupied = [];
  for (let [i, p] of m.build.entries()) {
    if (hypot(p[1] - ox, p[2] - oz) > 220) continue;
    occupied.push([p[1], p[2]]);
    house(p, p[0] || 3.4 * (1 + floor(rand(i) * 4)), i);
  }
  let trees = [];
  for (let r of sel)
    if (r.len > 11 && hypot(r.x - ox, r.z - oz) < 300)
      for (let s = 7; s < r.len - 5; s += city ? 16 : 21)
        for (let j of [-1, 1]) {
          let p = point(r, s / r.len, j * (r.w / 2 + 2)),
            q = point(r, s / r.len, j * (r.w / 2 + 9)),
            { x, z } = q;
          if (hypot(x - ox, z - oz) > 190) continue;
          if (
            mode &&
            rand(r.i + s + j) < (city ? 0.28 : 0.75) &&
            closest(p, near(p.x, p.z, 0)).d > r.w * 0.5
          )
            trees.push(p);
          if (
            mode &&
            (city || rand(r.i + s) < 0.32) &&
            closest(q).d > 9 &&
            !occupied.some(([u, v]) => hypot(x - u, z - v) < 13)
          ) {
            occupied.push([x, z]);
            house(
              [0, x - 5, z - 5, x + 5, z - 5, x + 5, z + 5, x - 5, z + 5],
              (1 + floor(rand(s + r.i) * 4)) * 3.4,
              r.i,
            );
          }
        }
  if (!mode) {
    for (let p of woods) if (dist(p, player) < 190) trees.push(p);
    for (let b of blocks)
      if (b.fake && hypot(b.p[1] - ox, b.p[2] - oz) < 220)
        house(b.p, b.height, b.i);
  }
  let mesh = new THREE.BufferGeometry();
  mesh.setAttribute("position", new THREE.Float32BufferAttribute(geo, 3));
  mesh.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  mesh.computeVertexNormals();
  world.add(
    new THREE.Mesh(
      mesh,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
    ),
  );
  for (let j of [0, 1]) {
    let inst = new THREE.InstancedMesh(
      j
        ? new THREE.DodecahedronGeometry(2.5)
        : new THREE.CylinderGeometry(0.22, 0.32, 4, 6),
      new THREE.MeshLambertMaterial({ color: j ? 0x448357 : 0x75543d }),
      trees.length,
    );
    trees.forEach((p, i) =>
      inst.setMatrixAt(
        i,
        new THREE.Matrix4().makeTranslation(p.x, j ? 5 : 2, p.z),
      ),
    );
    world.add(inst);
  }
  for (let n of signalList)
    if (conf[8] && dist(n, player) < 170) {
      for (let r of n.adj) {
        let a = angle(r.s === n ? r.b : r.s, n),
          p = pos({ ...n, a }, -7, -r.w / 2 - 0.6);
        block(world, p.x, 2.2, p.z, 0.2, 4.4, 0.2, 0x263340);
        block(world, p.x, 4.55, p.z, 0.88, 1.55, 0.88, 0x12202a);
        let light = block(
          world,
          p.x,
          4.6,
          p.z,
          0.93,
          0.65,
          0.93,
          0x35ff73,
          true,
        );
        lights.push({ light, n, a });
      }
    }
  for (let [x, z, name, t] of m.places)
    if (hypot(x - ox, z - oz) < 140 && t != "place")
      sign(name, x, z, 5 + rand(x) * 3);
  for (let p of parked)
    if (dist(p, player) < 205) {
      let v = vehicle(p.color, p.type);
      v.position.set(p.x, 0, p.z);
      v.rotation.y = -p.a;
      world.add(v);
    }
  if (mode) {
    let p = dest.target;
    let pole = block(world, p.x, 6, p.z, 0.55, 12, 0.55, 0xc3ff47, true);
    pole.material.transparent = true;
    pole.material.opacity = 0.72;
    if (dest.park && !dest.find) {
      let bay = block(world, p.x, 0.05, p.z, 3.3, 0.05, 9, 0x92ff4b, true);
      bay.rotation.y = -p.a;
    }
  }
  let batches = new Map();
  world.updateMatrixWorld(true);
  world.traverse((o) => {
    if (
      !o.isMesh ||
      o.isInstancedMesh ||
      o.material.transparent ||
      (o.material.isMeshBasicMaterial && lights.some((l) => l.light === o))
    )
      return;
    let cylinder = o.geometry.type == "CylinderGeometry";
    if (!cylinder && o.geometry.type != "BoxGeometry") return;
    let key = +cylinder + 2 * Number(!!o.material.isMeshBasicMaterial);
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(o);
  });
  for (let [k, items] of batches) {
    let g =
      k % 2
        ? new THREE.CylinderGeometry(0.37, 0.37, 0.25, 12)
        : new THREE.BoxGeometry(1, 1, 1);
    let batch = new THREE.InstancedMesh(
      g,
      k >= 2 ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial(),
      items.length,
    );
    items.forEach((o, i) => {
      let p = o.geometry.parameters;
      let mat = o.matrixWorld.clone();
      if (k % 2 === 0) mat.scale(new THREE.Vector3(p.width, p.height, p.depth));
      batch.setMatrixAt(i, mat);
      batch.setColorAt(i, o.material.color);
      dispose(o);
    });
    world.add(batch);
  }
  tex.needsUpdate = true;
}
function render3() {
  if (hypot(player.x - ox, player.z - oz) > 65) rebuild();
  for (let { light, n, a } of lights)
    light.material.color.set(red(n, a) ? 0xff3426 : 0x34ff85);
  for (let s of markers) {
    let d = dist(s.position, player);
    s.visible = d < 62;
    s.scale.setScalar(clamp(d * 0.28, 4, 15));
    s.scale.y *= 0.176;
  }
  for (let b of bots) {
    if (!b.obj && dist(b, player) < 110) {
      b.obj = vehicle(b.color, b.type);
      models.add(b.obj);
    }
    if (b.obj) {
      b.obj.visible = dist(b, player) < 115;
      b.obj.position.set(b.x, 0, b.z);
      b.obj.rotation.y = -b.a;
    }
  }
  playerModel.position.set(player.x, jumpY, player.z);
  playerModel.rotation.y = -player.a;
  if (walking) {
    let a = player.v ? sin(stride) * 0.62 : 0;
    avatarParts.forEach(
      (part, i) =>
        (part.rotation.x = jumpY ? (i % 2 ? -1.7 : 0.4) : [a, -a, -a, a][i]),
    );
    let p = pos({ ...player, a: camA }, -4.7),
      q = pos({ ...player, a: camA }, 4);
    camera.position.set(p.x, 2.8 + jumpY * 0.4, p.z);
    camera.lookAt(q.x, 1.08 + jumpY * 0.6, q.z);
  } else {
    let p = pos({ ...player, a: camA }, conf[0] == 3 ? -9 : -6.4),
      q = pos({ ...player, a: camA }, 10);
    camera.position.set(p.x, conf[0] == 3 ? 4.6 : 3.05, p.z);
    camera.lookAt(q.x, 1, q.z);
  }
  if (conf[4] == 1)
    rain.position.set(player.x, 3 - ((time * 14) % 6), player.z);
  renderer.render(scene, camera);
}
let localCars = [],
  carAnchor = null,
  last,
  deadline,
  cool = {},
  safe,
  closestRoad,
  nextNav,
  remaining,
  brakeHold,
  frame = 0,
  initial,
  assist,
  turn = 0;
function red(n, a) {
  return abs(cos(a - n.a)) > 0.68 != (floor(time / 7 + n.id) % 2 === 0);
}
function tell(str, secs = 2) {
  $("msg").textContent = str;
  $("msg").hidden = false;
  lastMsg = time + secs;
}
function fine(what, cost, delay = 3, damage = 0) {
  if (time < (cool[what] || 0)) return;
  cool[what] = time + delay;
  cost *= conf[7];
  cash += cost;
  condition = max(0, condition - damage * [0, 0.5, 1, 2][conf[9]]);
  tell(what + (cost ? "  −₹" + cost : ""));
}
function stop() {
  running = false;
  keys = {};
  document
    .querySelectorAll(".pressed")
    .forEach((b) => b.classList.remove("pressed"));
}
function resume() {
  if (!active) return;
  last = performance.now();
  running = true;
}
function home() {
  remember();
  stop();
  active = false;
  mapOpen = false;
  $("menu").hidden = false;
  $("race").hidden = true;
  $("mapclose").hidden = true;
  if (renderer) renderer.domElement.hidden = true;
  dispose(scene);
  scene = null;
  selectCity(city);
}
function pauseGame() {
  if (!running) return;
  remember();
  stop();
  popup(
    "Drive paused",
    "<p class=sub>Use the mini-map to check your route. Reset moves you back to a safe spot. Press P to pause while driving.</p>",
    [
      ["Resume", resume],
      ["Restart", start],
      ["Menu", home],
    ],
  );
}
function finish(win) {
  stop();
  let stars = win ? 1 + (condition >= 75) + (cash === 0) : 0;
  if (win) {
    let key = city + "-" + mode;
    stats[key] = max(stats[key] || 0, stars);
    try {
      localStorage.inddrive2 = JSON.stringify(stats);
    } catch {}
  }
  let opts = [
    ["Retry", start],
    ["Menu", home],
  ];
  if (win && mode < 15)
    opts.unshift([
      "Next stage",
      () => {
        $("mode").value = mode + 1;
        choose();
        start();
      },
    ]);
  popup(
    win ? "Stage complete" : condition <= 0 ? "Vehicle damaged" : "Time is up",
    "<h2><em>" +
      "★".repeat(stars) +
      "</em></h2><p>" +
      round(time) +
      " s · " +
      round(condition) +
      "% condition · ₹" +
      cash +
      " fines</p>",
    opts,
  );
}
function populate() {
  parked = [];
  bots = [];
  carAnchor = null;
  for (let r of roads)
    if (r.len > 17 && r.w >= 7.5) {
      for (let l = 10; l < r.len - 7; l += [999, 49, 29, 17][conf[3]]) {
        if (!conf[3] || rand(r.i + l) > conf[3] * 0.25 + 0.2) continue;
        let j = rand(r.i + l + 1),
          p = point(r, l / r.len, (r.w / 2 - 0.84) * (j > 0.5 ? 1 : -1));
        if (
          dist(p, spawn) < 15 ||
          dist(p, dest.target) < 13 ||
          [...near(p.x, p.z, 0)].some(
            (o) => o != r && project(p, o).d < o.w * 0.5 + 1,
          )
        )
          continue;
        parked.push({
          ...p,
          color: paints[floor(rand(l + r.i + 98) * paints.length)],
          type: floor(rand(r.i + l * 3) * 3),
        });
      }
    }
  if (mode && dest.find)
    parked.push({ ...dest.target, color: 0xffdf00, type: 0, special: true });
  for (let r of roads
    .filter((r) => r.len > 24 && r.w >= 8)
    .sort((a, b) => dist(a, player) - dist(b, player))
    .slice(0, [0, 13, 30, 54][conf[2]])) {
    let p = point(r, 0.47, r.o ? 0 : -r.w * 0.18);
    if (dist(p, player) > 14)
      bots.push({
        ...p,
        r,
        from: r.s,
        to: r.b,
        progress: r.len * 0.47,
        color: paints[r.i % 6],
        type: r.i % 3,
      });
  }
}
function start(restore = false) {
  stop();
  dispose(scene);
  scene = null;
  choose();
  active = true;
  conf = getConf();
  safe = { ...player };
  cash = time = brakeHold = turn = 0;
  cool = {};
  condition = 100 - conf[5] * 25;
  nextNav = 0;
  remaining = graph.d[dest.end.id] + spawn.r.len;
  deadline = conf[6]
    ? 20 + max(350, remaining) / [1, 3.8, 6, 9][conf[6]]
    : Infinity;
  $("menu").hidden = true;
  $("race").hidden = false;
  populate();
  setupFree();
  if (restore === true && !mode) loadTrip();
  three = true;
  $("cam").disabled = false;
  try {
    init3();
  } catch (e) {
    three = false;
    console.warn("3D unavailable", e);
    $("cam").disabled = true;
    if (renderer) renderer.domElement.hidden = true;
  }
  $("cam").textContent = three ? "2D" : "3D";
  tell(
    mode
      ? $("brief").textContent
      : walking
        ? "WASD to walk · F to enter · K for engine"
        : "Press K to start",
    3,
  );
  resume();
  draw();
}
function reset() {
  if (!running) return;
  if (!mode) {
    if (walking) {
      let p = point(spawn.r, 0.14, 0);
      safe = { ...p, v: 0 };
    } else {
      if (!fuel) fuel = 50;
      if (!condition) condition = 75;
    }
  }
  player = { ...safe, v: 0 };
  camA = player.a;
  carAnchor = null;
  nextNav = 0;
  tell("Back on the road");
}
function moveTraffic(dt) {
  for (let b of bots) {
    let light = conf[8] && signalList.find((n) => n.id == b.to.id);
    if (
      !(light && red(light, b.a) && b.r.len - b.progress < 9) &&
      dist(b, player) > 4.4
    )
      b.progress += dt * (6 + conf[2] * 1.25);
    if (b.progress > b.r.len) {
      let opts = b.to.e
        .filter(([n, r]) => n !== b.from && r.w >= 7)
        .sort(
          ([u], [v]) =>
            abs(wrap(angle(b.to, u) - b.a)) - abs(wrap(angle(b.to, v) - b.a)),
        );
      let [n, nr] = opts[0] || b.to.e[0] || [b.from, b.r];
      b.from = b.to;
      b.to = n;
      b.r = nr;
      b.progress = 0;
    }
    Object.assign(
      b,
      pos(
        { ...b.from, a: angle(b.from, b.to) },
        b.progress,
        b.r.o ? 0 : -b.r.w * 0.18,
      ),
    );
  }
}
function drive(dt) {
  time += dt;
  let old = { ...player },
    q = closest(player),
    r = q.r,
    forward = keys.w || keys.ArrowUp,
    back = keys.s || keys.ArrowDown,
    v = player.v,
    steer = +!!(keys.d || keys.ArrowRight) - !!(keys.a || keys.ArrowLeft),
    wet = conf[4] == 1;
  if (walking) {
    walk(dt, steer, forward, back);
    moveTraffic(dt);
    if (time >= deadline) finish(false);
    return;
  }
  if (!motor) {
    moveTraffic(dt);
    if (time >= deadline) finish(false);
    return;
  }
  if (!back) brakeHold = 0;
  if (keys[" "]) v = Math.sign(v) * max(0, abs(v) - 18 * dt);
  else if (forward)
    v += dt * (v < 0 ? 14 : [6.4, 5.65, 4.9, 4.15, 5.3][conf[0]]);
  else if (back) {
    if (v > 0.1) {
      v = max(0, v - (wet ? 8 : 13) * dt);
      brakeHold = 0;
    } else if ((brakeHold += dt) > 0.28) v -= 4 * dt;
  } else v = Math.sign(v) * max(0, abs(v) - 2.6 * dt);
  v = clamp(
    v,
    -6,
    min([50, 80, 120, 160][conf[1]], [160, 140, 108, 92, 135][conf[0]]) / 3.6,
  );
  if (!mode) {
    let cap = conf[0] === 1 || conf[0] === 4 ? 13 : 8;
    if (dirt && v > cap) v = max(cap, v - dt * 8);
    fuel = max(0, fuel - dt * (0.013 + abs(v) * 0.003));
    if (!fuel) {
      motor = false;
      player.v = 0;
      syncButtons();
      tell("Empty tank · Reset to refuel");
      return;
    }
  }
  turn += (steer - turn) * min(1, dt * (wet ? 6 : 11));
  player.a +=
    turn *
    clamp(v * 0.28, -1.45, 1.65) *
    dt *
    (1 - conf[0] * 0.075) *
    (wet ? 0.84 : 1);
  if (!dirt && !conf[11] && !steer && v > 0 && r) {
    let da = wrap(r.a - player.a);
    if (abs(da) > PI / 2) da = wrap(da + PI);
    if (abs(da) < 0.47) player.a += da * min(1, dt * 3);
  }
  camA += wrap(player.a - camA) * min(1, dt * 8);
  Object.assign(player, pos(player, v * dt));
  player.v = v;
  let nearby = near(player.x, player.z),
    hit = false;
  q = closest(player, nearby);
  r = q.r;
  dirt =
    !r || ![...nearby].some((rr) => project(player, rr).d < rr.w / 2 + 0.45);
  if (dirt && mode) {
    fine("Off road", 100, 3, 2);
    hit = true;
  }
  if (
    !mode &&
    dirt &&
    (blocked(player) ||
      blocked(pos(player, Math.sign(v) * lengths[conf[0]] * 0.45)))
  ) {
    hit = true;
    fine("Obstacle", 100, 2, abs(v) * 0.36);
  }
  moveTraffic(dt);
  if (!carAnchor || dist(carAnchor, player) > 32) {
    carAnchor = { ...player };
    localCars = parked.filter((p) => dist(p, player) < 56);
  }
  for (let p of [...localCars, ...bots]) {
    if (dist(p, player) > 7) continue;
    let dx = player.x - p.x,
      dz = player.z - p.z;
    if (
      abs(dx * cos(p.a) + dz * sin(p.a)) < 1.8 &&
      abs(dx * sin(p.a) - dz * cos(p.a)) < 3.75 + conf[0] * 0.34 &&
      dist(p, player) < dist(p, old)
    ) {
      fine("Collision", 500, 2, 6 + abs(v) * 0.65);
      hit = true;
      break;
    }
  }
  if (hit) {
    player = old;
    player.v = 0;
  }
  if (abs(v) * 3.6 > [30, 50, 70][conf[10]] + 2) fine("Speeding", 250, 6);
  if (r && v > 3 && r.o && cos(player.a - r.a) < -0.6)
    fine("Wrong way", 400, 6);
  if (conf[8])
    for (let n of signalList)
      if (dist(n, player) < 7 && dist(n, old) >= 7 && red(n, player.a))
        fine("Red light", 500, 5);
  if (
    !hit &&
    r &&
    q.d < r.w * 0.32 &&
    dist(player, safe) > 25 &&
    !localCars.some((p) => dist(p, player) < 7)
  )
    safe = { ...player };
  if (!mode && condition <= 0) {
    player.v = 0;
    motor = false;
    syncButtons();
    tell("Damaged · Reset or exit");
    return;
  }
  if (condition <= 0 || time >= deadline) {
    finish(false);
    return;
  }
  if (mode) {
    let d = dist(player, dest.target);
    if (
      (!dest.park && d < 10) ||
      (dest.find && d < 8 && abs(v) < 0.7) ||
      (dest.park &&
        !dest.find &&
        d < 2.6 &&
        abs(v) < 0.6 &&
        abs(cos(player.a - dest.target.a)) > 0.9)
    ) {
      finish(true);
      return;
    }
    if (d < 14 && dest.park)
      tell(
        dest.find
          ? "Stop beside the yellow car"
          : "Align and stop in the green bay",
        0.4,
      );
    while (route.length > 1 && dist(route[0], player) < 9) route.shift();
    if (time >= nextNav && r) {
      nextNav = time + 1.3;
      let root = r.o || cos(player.a - r.a) > 0 ? r.b : r.s;
      let g = paths(root);
      if (g.d[dest.end.id] < Infinity) makeRoute(root, g);
      if (dest.park && (d < 55 || r === dest.rr)) route = [dest.target];
      remaining = route.reduce(
        (sum, n, i) => sum + dist(n, i ? route[i - 1] : player),
        0,
      );
    }
  }
  closestRoad = r;
}
function topDown() {
  let c = ctx,
    k = clamp(min(W, H) / (walking ? 23 : 32 + abs(player.v) * 0.45), 10, 38);
  c.save();
  c.translate(W / 2, H * 0.61);
  c.rotate(-camA);
  c.scale(k, k);
  c.translate(-player.x, -player.z);
  c.fillStyle = conf[4] == 3 ? "#14232e" : "#55785d";
  c.fillRect(player.x - 400, player.z - 400, 800, 800);
  for (let a of m.areas) {
    c.fillStyle = a[0] ? "#437f9d" : "#65955a";
    poly(c, a);
  }
  if (!mode) {
    for (let b of blocks)
      if (b.fake && hypot(b.p[1] - player.x, b.p[2] - player.z) < 160) {
        c.fillStyle = "#c7b9a8";
        poly(c, b.p);
      }
    for (let q of woods)
      if (dist(q, player) < 110) {
        c.fillStyle = "#162e2999";
        c.beginPath();
        c.arc(q.x + 0.7, q.z + 0.75, 2, 0, 7);
        c.fill();
        c.fillStyle = "#27563c";
        c.beginPath();
        c.arc(q.x, q.z, 1.75, 0, 7);
        c.fill();
        c.fillStyle = "#549249";
        c.beginPath();
        c.arc(q.x - 0.35, q.z - 0.32, 1.39, 0, 7);
        c.fill();
      }
  }
  for (let p of m.build)
    if (hypot(p[1] - player.x, p[2] - player.z) < 200) {
      c.save();
      c.translate(1.75, 1.95);
      c.fillStyle = "#13263869";
      poly(c, p);
      c.restore();
      c.fillStyle = "#d6c9b4";
      poly(c, p);
    }
  let rs = near(player.x, player.z, 2);
  for (let j of [0, 1, 2])
    for (let r of rs) {
      if (j == 2 && r.w < 8) continue;
      c.beginPath();
      c.moveTo(r.x, r.z);
      c.lineTo(r.b.x, r.b.z);
      c.lineCap = "round";
      c.strokeStyle = ["#d0c8b7", "#39414b", "#f5f1d8"][j];
      c.lineWidth = j == 2 ? 0.16 : r.w + (j ? 0 : 1.7);
      c.setLineDash(j == 2 ? [3, 4] : []);
      c.stroke();
    }
  c.setLineDash([]);
  if (mode) {
    c.beginPath();
    c.moveTo(player.x, player.z);
    for (let n of route) c.lineTo(n.x, n.z);
    c.strokeStyle = "#bdff72aa";
    c.lineWidth = 0.5;
    c.stroke();
    let p = dest.target;
    c.save();
    c.translate(p.x, p.z);
    c.rotate(p.a || 0);
    c.strokeStyle = "#caff59";
    c.lineWidth = 0.4;
    c.strokeRect(-1.55, -4, 3.1, 8);
    c.restore();
  }
  if (conf[8])
    for (let n of signalList) {
      c.fillStyle = red(n, player.a) ? "#ff584f" : "#25fa89";
      c.beginPath();
      c.arc(n.x, n.z, 1, 0, 7);
      c.fill();
    }
  for (let p of [
    ...(carAnchor ? localCars : parked),
    ...bots,
    ...(walking ? [] : [player]),
  ]) {
    if (dist(p, player) > 170) continue;
    c.save();
    c.translate(p.x, p.z);
    c.rotate(p.a);
    overheadCar(
      c,
      p === player ? conf[0] : p.type,
      p === player ? (ride?.color ?? 0xff6033) : p.color,
    );
    c.restore();
  }
  if (walking) topWalker(c);
  c.restore();
  if (conf[4] == 2) {
    c.fillStyle = "#e3ecf166";
    c.fillRect(0, 0, W, H);
  }
}
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (three) {
    try {
      render3();
    } catch (err) {
      console.warn(err);
      three = false;
      renderer.domElement.hidden = true;
      $("cam").disabled = true;
      $("cam").textContent = "3D";
      topDown();
    }
  } else topDown();
  if (conf[4] == 1 && !three) {
    ctx.strokeStyle = "#c6d8ee77";
    ctx.beginPath();
    for (let i = 0; i < 130; i++) {
      let x = rand(i) * W,
        y = (rand(i + 56) * H + time * 470) % H;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y + 15);
    }
    ctx.stroke();
  }
  let sig =
    conf[8] &&
    signalList.find(
      (n) =>
        dist(player, n) < 42 &&
        dist(player, n) > 6 &&
        abs(wrap(angle(player, n) - player.a)) < 0.5,
    );
  $("goal").textContent = mode
    ? (dest.find ? "Yellow car" : dest.park ? "Park" : "Reach") +
      " · " +
      dest.t.name +
      " · " +
      round(remaining) +
      " m"
    : cities[city] + " · Free drive";
  $("info").textContent =
    "Condition " +
    round(condition) +
    "%  ·  ₹" +
    cash +
    " fines  ·  " +
    (deadline == Infinity ? floor(time) : Math.ceil(deadline - time)) +
    " s" +
    (sig ? (red(sig, player.a) ? "  🔴 Stop" : "  🟢 Go") : "");
  $("speed").innerHTML =
    "<strong>" +
    round(abs(player.v) * 3.6) +
    "</strong> " +
    (player.v < 0 ? "R" : "km/h") +
    " · " +
    [30, 50, 70][conf[10]] +
    " limit";
  footHUD();
  if (time > lastMsg) $("msg").hidden = true;
  if (!three) {
    let labels = m.places
      .filter((p) => hypot(p[0] - player.x, p[1] - player.z) < 44)
      .slice(0, 3);
    ctx.textAlign = "center";
    ctx.font = "bold 14px Arial";
    for (let [u, v, name] of labels) {
      let k = clamp(
          min(W, H) / (walking ? 23 : 32 + abs(player.v) * 0.45),
          10,
          38,
        ),
        x =
          W / 2 + k * ((u - player.x) * cos(camA) + (v - player.z) * sin(camA)),
        y =
          H * 0.61 +
          k * ((v - player.z) * cos(camA) - (u - player.x) * sin(camA));
      if (hypot(x - W / 2, y - H * 0.61) > 66) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#142030";
        ctx.strokeText(name, x, y);
        ctx.fillStyle = "#fff";
        ctx.fillText(name, x, y);
      }
    }
  }
  chart(miniCtx, 396, 396, 2.25, player.x, player.z, 198, 232, player.a);
  if (mode && route.length) {
    let n = route.find((n) => dist(n, player) > 12) || dest.target,
      da = wrap(angle(player, n) - player.a);
    carIcon(ctx, W / 2, H * 0.22, da, 15, "#c1fc57");
  }
}
function loop(now) {
  if (running) {
    let dt = clamp((now - last) / 1000, 0, 0.15);
    last = now;
    while (dt > 0 && running) {
      drive(min(dt, 0.025));
      dt -= 0.025;
    }
    if (running && (walking || abs(player.v) > 0.01 || frame++ % 3 == 0))
      draw();
  }
  requestAnimationFrame(loop);
}
function openMap() {
  stop();
  mapOpen = true;
  atlasZoom = active ? 4 : 1;
  atlasX = active ? player.x : 0;
  atlasZ = active ? player.z : 0;
  $("menu").hidden = $("race").hidden = true;
  $("mapclose").hidden = false;
  canvas.style.touchAction = "none";
  preview();
}
function closeMap() {
  mapOpen = false;
  $("mapclose").hidden = true;
  canvas.style.touchAction = "";
  if (active) {
    $("race").hidden = false;
    resume();
  } else {
    $("menu").hidden = false;
    preview();
  }
}
let drag = null;
canvas.onpointerdown = (e) => {
  if (mapOpen) {
    drag = [e.clientX, e.clientY, atlasX, atlasZ];
    canvas.setPointerCapture(e.pointerId);
  }
};
canvas.onpointermove = (e) => {
  if (drag) {
    let k = (min(W, H) / 4100) * atlasZoom;
    atlasX = clamp(drag[2] + (drag[0] - e.clientX) / k, -2000, 2000);
    atlasZ = clamp(drag[3] + (drag[1] - e.clientY) / k, -2000, 2000);
    preview();
  }
};
canvas.onpointerup = canvas.onpointercancel = () => (drag = null);
canvas.onwheel = (e) => {
  if (mapOpen) {
    atlasZoom = clamp(atlasZoom * (e.deltaY > 0 ? 0.8 : 1.25), 1, 18);
    preview();
  }
};
$("mapclose").innerHTML =
  "<button id=plus>+</button> <button id=minus>−</button> <button id=close>Close map</button>";
$("plus").onclick = () => {
  atlasZoom = min(18, atlasZoom * 1.6);
  preview();
};
$("minus").onclick = () => {
  atlasZoom = max(1, atlasZoom / 1.6);
  preview();
};
$("close").onclick = closeMap;
$("mini").onclick = $("atlas").onclick = openMap;
$("mode").onchange = choose;
$("start").onclick = start;
$("pause").onclick = pauseGame;
$("reset").onclick = reset;
$("cam").onclick = () => {
  if (!running) return;
  three = !three;
  renderer.domElement.hidden = !three;
  $("cam").textContent = three ? "2D" : "3D";
};
[...$("cities").children].forEach((b, j) => (b.onclick = () => selectCity(j)));
for (let b of document.querySelectorAll("[data-key]")) {
  b.onpointerdown = (e) => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    keys[b.dataset.key] = true;
    b.classList.add("pressed");
  };
  b.onpointerup =
    b.onlostpointercapture =
    b.onpointercancel =
      () => {
        keys[b.dataset.key] = false;
        b.classList.remove("pressed");
      };
  b.oncontextmenu = (e) => e.preventDefault();
}
$("swap").onclick = interact;
$("engine").onclick = ignition;
$("jump").onclick = jump;
$("continue").onclick = () => start(true);
$("diff").onchange = resumeLink;
window.onpagehide = remember;
const key = (e) => (e.key.length == 1 ? e.key.toLowerCase() : e.key);
window.onkeydown = (e) => {
  if (mapOpen && e.key === "Escape") {
    closeMap();
    return;
  }
  if (!running) return;
  let k = key(e);
  if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", " "].includes(k))
    e.preventDefault();
  if (!e.repeat) {
    if (k == "f") interact();
    if (k == "k") ignition();
    if (k == " ") jump();
    if (k == "m") openMap();
  }
  keys[k] = true;
  if (k == "p" || k == "Escape") pauseGame();
  if (k == "r") reset();
};
window.onkeyup = (e) => (keys[key(e)] = false);
window.onblur = () => {
  if (running) pauseGame();
};
window.onresize = resize;
resize();
selectCity(0);
requestAnimationFrame(loop);
