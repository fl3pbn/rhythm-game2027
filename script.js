const $ = (id) => document.getElementById(id);

/* ===== 1. リズムの設定（拍は0始まり） ===== */
// beats:1コンパスの拍数 perFace:1面の拍数 golpe:打つ拍 accent:高い音の拍
// gap:マスの間隔 size:マスの半径
const RHYTHMS = {
  // 4拍子：1コンパス目は1回打ち、2コンパス目は二度打ち。countは数字の折り返し
  4: {
    beats: 8,
    perFace: 4,
    count: 4,
    double: true,
    golpe: new Set([0, 1, 2, 3, 4, 5, 6, 7]),
    accent: [0, 4],
    gap: 0.2,
    size: 0.08,
  },
  // 6拍子：1と4を打つ（コードでは0始まりなので0と3）
  6: {
    beats: 6,
    perFace: 6,
    golpe: new Set([0, 3]),
    accent: [0, 3],
    gap: 0.128,
    size: 0.058,
  },
  12: {
    beats: 12,
    perFace: 6,
    golpe: new Set([2, 5, 7, 9, 11]),
    accent: [2, 5, 7, 9, 11],
    gap: 0.128,
    size: 0.058,
  },
};
let rhythm, beats, perFace, golpe, cellCount;
function useRhythm(key) {
  rhythm = RHYTHMS[key];
  ({ beats, perFace, golpe } = rhythm);
  cellCount = perFace * 4; // 箱は4面
  for (const k in RHYTHMS) $("r" + k).setAttribute("aria-pressed", k == key);
}
const results = []; // 面ごとのマスの判定結果

// n拍目が二度打ちのコンパスか
const isDouble = (n) => !!rhythm.double && ((n % 16) + 16) % 16 >= 8;

/* ===== 2. 音（メトロノーム） ===== */
let ac,
  timer,
  running = false,
  t0 = 0,
  spb = 0.75,
  next = 0,
  hits = new Set();
function beep(t, freq, volume = 0.3) {
  const o = ac.createOscillator(),
    v = ac.createGain();
  o.frequency.value = freq;
  v.gain.setValueAtTime(volume, t);
  v.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  o.connect(v).connect(ac.destination);
  o.start(t);
  o.stop(t + 0.05);
}
function schedule() {
  while (t0 + next * spb < ac.currentTime + 0.15) {
    if (next >= 0 && $("click").checked) {
      // 本編：アクセントは低い「ボン」、ほかは「ポ」
      const isAccent = rhythm.accent.includes(next % beats);
      if (isAccent) beep(t0 + next * spb, 450, 0.7);
      else beep(t0 + next * spb, 900);
      if (isDouble(next)) beep(t0 + (next + 0.5) * spb, 900); // 裏の音
    }
    // 始まる前のカウント（3・2・1）は高めの「ピ」
    if (next < 0 && $("click").checked) beep(t0 + next * spb, 1200);
    next++;
  }
}

/* ===== 3. 判定とマイク ===== */
function strike(t) {
  if (!running) return;
  const time = t,
    u = (time - t0) / spb;
  let k = Math.round(u * 2) / 2; // 近い半拍
  if (k % 1 && !isDouble(Math.floor(k))) k = Math.round(u);
  const n = Math.floor(k),
    half = k > n ? 1 : 0;
  if (n < 0 || !golpe.has(n % beats) || hits.has(k)) return;
  const diff = Math.round((u - k) * spb * 1000);
  if (Math.abs(diff) > spb * (isDouble(n) ? 250 : 400)) return;
  hits.add(k);
  const result = Math.abs(diff) <= 60 ? "ok" : diff < 0 ? "early" : "late",
    i = n % cellCount;
  if (isDouble(n)) (results[i] = results[i] || [])[half] = result;
  else results[i] = result;
}
let stream, node;
async function openMic() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    node = ac.createScriptProcessor(512, 1, 1);
    let floor = 0.005,
      last = 0;
    node.onaudioprocess = (e) => {
      const a = e.inputBuffer.getChannelData(0);
      const threshold = Math.max(0.05, floor * 4);
      const at = a.findIndex((v) => Math.abs(v) > threshold);
      const peak = a.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
      floor = floor * 0.98 + Math.min(peak, 0.05) * 0.02;
      if (at < 0) return;
      const t = ac.currentTime - (a.length - at) / ac.sampleRate;
      if (t - last > Math.min(0.18, spb * 0.3)) strike(t); // 二度打ちも拾える間隔
      last = t;
    };
    ac.createMediaStreamSource(stream).connect(node);
    node.connect(ac.destination);
    $("msg").textContent = "";
  } catch (e) {
    $("msg").textContent =
      "ここではマイクが使えません。SafariかChromeで開いて、マイクを許可してください。";
  }
}
function closeMic() {
  if (node) node.onaudioprocess = null;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  node = stream = null;
}

/* ===== 4. 開始と停止 ===== */
let wakeLock;
async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock.request("screen");
  } catch (e) {}
}
function allowSleep() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}
document.addEventListener("visibilitychange", () => {
  if (running && document.visibilityState === "visible") keepAwake();
});

async function start() {
  $("go").disabled = true;
  ac = new (window.AudioContext || window.webkitAudioContext)();
  ac.resume();
  await openMic();
  spb = 60 / $("bpm").value;
  next = -3; // 1面ぶん数えてから始まる
  t0 = ac.currentTime + 0.3 + 3 * spb;
  hits.clear();
  results.length = 0;
  shownTurn = -1;
  running = true;
  keepAwake();
  timer = setInterval(schedule, 25);
  $("go").textContent = "止める";
  $("go").disabled = false;
}
function stop() {
  running = false;
  allowSleep();
  clearInterval(timer);
  closeMic();
  ac.close();
  $("go").textContent = "始める";
}
$("go").onclick = () => (running ? stop() : start());
$("bpm").oninput = (e) => {
  $("bv").textContent = e.target.value;
  if (running) stop();
};
// $("off").oninput = (e) => ($("ov").textContent = e.target.value);

/* ===== 5. 箱を描く ===== */
const g = $("cv").getContext("2d"),
  RAD = Math.PI / 180;
const TILT_C = Math.cos(25 * RAD),
  TILT_S = Math.sin(25 * RAD);
const WALL = ["rgba(140,144,150,.45)", "rgba(47,110,175,.65)"]; // 奇数・偶数コンパス
const LID = ["rgba(140,144,150,.4)", "rgba(47,110,175,.55)"];
const RESULT = { ok: "#009e73", early: "#56b4e9", late: "#d55e00" };
const compasOfFace = (f) => Math.floor((f * perFace) / beats) % 2;

// 3次元の点を、角度aだけ回して画面の座標にする
function project(x, y, z, a) {
  const X = x * Math.cos(a * RAD) + z * Math.sin(a * RAD),
    Z = z * Math.cos(a * RAD) - x * Math.sin(a * RAD);
  const Y = y * TILT_C + Z * TILT_S,
    D = Z * TILT_C - y * TILT_S - 0.5,
    k = 2.75 / (2.75 - D);
  return [500 + X * k * 720, 300 + Y * k * 720, k];
}
// 角の丸い四角の輪郭。3番目の値はその点の向き（度）
function ring(half, r) {
  const out = [];
  [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].forEach(([sx, sz], q) => {
    for (let i = 0; i <= 12; i++) {
      const deg = q * 90 + i * 7.5;
      out.push([
        sx * (half - r) + r * Math.sin(deg * RAD),
        sz * (half - r) + r * Math.cos(deg * RAD),
        deg,
      ]);
    }
  });
  return out;
}
const OUT = ring(0.5, 0.12),
  HOLE = ring(0.445, 0.12),
  N = OUT.length;
// 輪郭の線分iがどの面（0〜3）に属するか
const faceOfSegment = (i) =>
  Math.round((OUT[i][2] + (i === N - 1 ? 360 : OUT[(i + 1) % N][2])) / 180) % 4;

function path(points) {
  points.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.closePath();
}
function fill(points, color) {
  g.beginPath();
  path(points);
  g.fillStyle = color;
  g.fill();
}
const quad = (i, a) => {
  const [A, B] = [OUT[i], OUT[(i + 1) % N]];
  return [
    project(A[0], -0.125, A[1], a),
    project(B[0], -0.125, B[1], a),
    project(B[0], 0.125, B[1], a),
    project(A[0], 0.125, A[1], a),
  ];
};
// 同じ色の壁はまとめて塗り、筋を出さない
function walls(front, a) {
  const quads = OUT.map((_, i) => quad(i, a));
  [0, 1].forEach((color) => {
    g.beginPath();
    quads.forEach((q, i) => {
      const [p, r, s] = q,
        facing =
          (r[0] - p[0]) * (s[1] - p[1]) - (r[1] - p[1]) * (s[0] - p[0]) > 0;
      if (facing === front && compasOfFace(faceOfSegment(i)) === color) path(q);
    });
    g.fillStyle = WALL[color];
    g.fill();
  });
}
function lid(a) {
  const top = (p) => project(p[0], -0.125, p[1], a);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    fill(
      [top(OUT[i]), top(OUT[j]), top(HOLE[j]), top(HOLE[i])],
      LID[compasOfFace(faceOfSegment(i))],
    );
  }
}
let spots = [],
  counting = true; // 押せる正面のマス
function dots(front, angle, cur, secondHalf) {
  for (let n = 0; n < cellCount; n++) {
    const face = Math.floor(n / perFace),
      a = angle + face * 90;
    if (Math.cos(a * RAD) > 0.35 !== front) continue;
    const beat = n % beats,
      x = ((n % perFace) - (perFace - 1) / 2) * rhythm.gap;
    const now = n === cur,
      on = golpe.has(beat),
      res = front && results[n],
      r = rhythm.size * (now ? 1.12 : 1);
    const points = [];
    for (let i = 0; i < 32; i++)
      points.push(
        project(
          x + r * Math.cos((i * Math.PI) / 16),
          r * Math.sin((i * Math.PI) / 16),
          0.5,
          a,
        ),
      );
    const base = on
      ? front
        ? "#e2b714"
        : "rgba(226,183,20,.45)"
      : "rgba(0,0,0,0)";
    const colorOf = (result) => (result ? RESULT[result] : base);
    const glow = () => {
      g.shadowColor = g.strokeStyle = "#fff";
      g.shadowBlur = 30;
      g.lineWidth = 10;
    };
    if (isDouble(n) && !(counting && face === 3)) {
      // 二度打ちは小さい丸2つ（左が1回目、右が2回目）。数字はなし
      [-0.05, 0.05].forEach((offset, h) => {
        const lit = now && h === (secondHalf ? 1 : 0),
          sr = 0.04 * (lit ? 1.15 : 1),
          small = [];
        for (let i = 0; i < 32; i++)
          small.push(
            project(
              x + offset + sr * Math.cos((i * Math.PI) / 16),
              sr * Math.sin((i * Math.PI) / 16),
              0.5,
              a,
            ),
          );
        g.save();
        if (lit) glow();
        fill(small, colorOf(res && res[h]));
        if (lit) g.stroke();
        g.restore();
      });
      if (front) {
        const c = project(x, 0, 0.5, a);
        spots.push({ beat, x: c[0], y: c[1], r: 360 * rhythm.gap * c[2] });
      }
      continue;
    }
    g.save();
    if (now) glow();
    fill(points, colorOf(res));
    if (now) g.stroke();
    g.restore();
    if (!front) continue;
    const c = project(x, 0, 0.5, a),
      u = project(x + 0.01, 0, 0.5, a),
      v = project(x, 0.01, 0.5, a),
      k = 7.2 * c[2];
    g.save();
    g.transform(
      (u[0] - c[0]) / k,
      (u[1] - c[1]) / k,
      (v[0] - c[0]) / k,
      (v[1] - c[1]) / k,
      c[0],
      c[1],
    );
    g.fillStyle = res || on ? "#1e1f21" : "#d1d0c5";
    g.font = "bold " + Math.round(750 * rhythm.size * c[2]) + "px system-ui";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText((beat % (rhythm.count || beats)) + 1, 0, 0);
    g.restore();
    spots.push({ beat, x: c[0], y: c[1], r: 360 * rhythm.gap * c[2] });
  }
}
$("cv").onclick = (e) => {
  const q = $("cv").getBoundingClientRect(),
    x = ((e.clientX - q.left) * 1000) / q.width,
    y = ((e.clientY - q.top) * 600) / q.height;
  const hit = spots.find((s) => Math.hypot(s.x - x, s.y - y) < s.r);
  if (hit) golpe.has(hit.beat) ? golpe.delete(hit.beat) : golpe.add(hit.beat);
};

// リズムの切り替え（演奏中なら止める）
for (const k in RHYTHMS)
  $("r" + k).onclick = () => {
    if (running) stop();
    useRhythm(k);
    results.length = 0;
  };
useRhythm(4);

/* ===== 6. 毎フレームの動き ===== */
let angle = 90,
  from = 90,
  to = 90,
  began = 0,
  shownTurn = -1;
function rotate(target, ms) {
  const t = performance.now();
  if (target !== to) {
    from = angle;
    to = target;
    began = t;
  }
  const p = ms ? Math.min(1, (t - began) / ms) : 1;
  angle =
    from + (to - from) * (p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) * (1 - p));
  if (!ms) from = to;
}
function draw() {
  const x = running ? (ac.currentTime - t0) / spb : 0; // 今が何拍目か
  const cur = !running || x < 0 ? -1 : Math.floor(x) % cellCount;
  const turn = running && x > 0 ? Math.floor((x + 0.8) / perFace) : 0;
  if (turn !== shownTurn) {
    shownTurn = turn;
    const f = (turn + 6) % 4;
    for (let j = 0; j < perFace; j++) delete results[f * perFace + j];
  }
  rotate(-90 * turn, running ? 450 : 0);
  counting = false;

  const countDown = running && x < 0;
  $("count").hidden = !countDown || x > -0.5;
  if (countDown) $("count").textContent = Math.min(3, Math.ceil(-x));
  spots = [];
  g.clearRect(0, 0, 1000, 600);
  walls(false, angle);
  dots(false, angle, cur, x % 1 >= 0.5);
  walls(true, angle);
  lid(angle);
  dots(true, angle, cur, x % 1 >= 0.5);
  requestAnimationFrame(draw);
}
draw();
