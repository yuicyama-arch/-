/**
 * 銃声とキル音の合成。波形を計算するだけで、Phaser には依存しない。
 *
 * 本物の銃声は「銃口の衝撃波 → 燃焼ガスの爆音 → 銃の機械音 → 壁からの反射 → 響き」が
 * 数ミリ秒ずつずれて重なったもの。それぞれを別に作り、最後に重ねる。
 */

const TAU = Math.PI * 2;
const noise = (): number => Math.random() * 2 - 1;
/** 1 を中心に ±amount だけばらつく倍率。同じ銃でも1発ごとに音を変える */
const vary = (amount: number): number => 1 + noise() * amount;

export interface ShotSpec {
  seconds: number;
  /** 銃口の衝撃波。ms が長いほど太い音になる */
  blast: { ms: number; gain: number };
  /** 弾が空気を裂く、ごく短い高音 */
  snap: { gain: number; decay: number };
  /** 爆音の本体。明るい音(from Hz)から、こもった音(to Hz)へ変わる */
  body: { from: number; to: number; close: number; gain: number; decay: number };
  /** 腹に来る低音。スマホでも聞こえるよう、下がりきる前の中音を強めにする */
  punch: { from: number; to: number; speed: number; gain: number; decay: number };
  /** 遊底などの機械音。at は発砲からの秒数、freq は金属の鳴る高さ */
  action: readonly { at: number; freq: number; gain: number }[];
  /** 壁からの反射。cutoff より高い音は失われる */
  echoes: readonly { at: number; gain: number; cutoff: number }[];
  /** 響き */
  tail: { gain: number; decay: number; cutoff: number };
  /** 音の潰し具合。大きいほど荒々しく、音圧が出る */
  drive: number;
}

/** 指数的に追従するローパスフィルタの係数 */
const smoothing = (hz: number, rate: number): number => 1 - Math.exp((-TAU * hz) / rate);

function peakOf(data: Float32Array): number {
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  return peak;
}

/** 直流のずれを取り、音割れしない範囲で大きさをそろえ、末尾を絞る */
function finish(data: Float32Array, rate: number, drive: number): Float32Array {
  const dc = smoothing(35, rate);
  let low = 0;
  for (let i = 0; i < data.length; i++) {
    low += dc * (data[i] - low);
    data[i] = Math.tanh((data[i] - low) * drive);
  }
  const scale = 0.96 / (peakOf(data) || 1);
  const fade = Math.min(data.length, rate * 0.03);
  for (let i = 0; i < data.length; i++) data[i] *= scale * Math.min(1, (data.length - 1 - i) / fade);
  return data;
}

/** 金属を叩いた音を書き足す。倍音の比が整数でないと、鐘ではなく金具らしくなる */
function addClank(out: Float32Array, rate: number, at: number, freq: number, gain: number): void {
  const start = Math.round(at * rate);
  const partials = [1, 1.73, 2.61, 3.87].map((r) => ({ f: freq * r * vary(0.015), g: gain / r, d: 90 + 45 * r }));
  const end = Math.min(out.length, start + Math.round(rate * 0.06));
  for (let i = start; i < end; i++) {
    const u = (i - start) / rate;
    let v = noise() * gain * Math.exp(-u * 700);
    for (const p of partials) v += Math.sin(TAU * p.f * u) * p.g * Math.exp(-u * p.d);
    out[i] += v;
  }
}

export function renderShot(rate: number, spec: ShotSpec): Float32Array {
  const { blast, snap, body, punch, tail } = spec;
  const out = new Float32Array(Math.ceil(rate * spec.seconds));

  const blastSec = (blast.ms / 1000) * vary(0.1);
  const bright = vary(0.12);
  const pitch = vary(0.04);
  let b1 = 0;
  let b2 = 0;
  let prev = 0;
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    // 圧力が跳ね上がり、いったん負に振れて戻る(衝撃波の形)
    const k = t / blastSec;
    let v = k < 12 ? blast.gain * (1 - k) * Math.exp(-k * 0.9) : 0;

    const n = noise();
    v += (n - prev) * 0.5 * snap.gain * Math.exp(-t * snap.decay);
    prev = n;

    // 2段のフィルタで、耳障りな「シャー」を残さず爆音だけにする
    const a = smoothing(body.to + body.from * bright * Math.exp(-t * body.close), rate);
    b1 += a * (n - b1);
    b2 += a * (b1 - b2);
    v += (b2 * 0.75 + b1 * 0.25) * body.gain * Math.exp(-t * body.decay);

    phase += (TAU * pitch * (punch.to + (punch.from - punch.to) * Math.exp(-t * punch.speed))) / rate;
    v += Math.sin(phase) * punch.gain * Math.exp(-t * punch.decay);
    out[i] = v;
  }

  // 反射は、機械音を足す前の「発砲そのもの」だけを遅らせて重ねる
  const dry = out.slice();
  for (const e of spec.echoes) {
    const delay = Math.round(e.at * vary(0.06) * rate);
    const a = smoothing(e.cutoff, rate);
    let y = 0;
    for (let i = delay; i < out.length; i++) {
      y += a * (dry[i - delay] - y);
      out[i] += y * e.gain;
    }
  }

  let r1 = 0;
  let r2 = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const a = smoothing(tail.cutoff * (0.35 + 0.65 * Math.exp(-t * 6)), rate);
    r1 += a * (noise() - r1);
    r2 += smoothing(180, rate) * (r1 - r2);
    // 低すぎる響きは、音を濁らせるだけなので引く
    out[i] += (r1 - r2) * tail.gain * Math.min(1, t * 60) * Math.exp(-t * tail.decay);
  }

  for (const c of spec.action) addClank(out, rate, c.at * vary(0.08), c.freq, c.gain);
  return finish(out, rate, spec.drive);
}

/** キル音: 着弾の打撃 → 砕ける音 → 仕留めた合図の金属音 → 倒れる音 */
export function renderKill(rate: number): Float32Array {
  const out = new Float32Array(Math.ceil(rate * 0.55));

  // 砕ける音は、ごく短い破裂を不規則に並べて作る
  const cracks = Array.from({ length: 7 }, (_, i) => ({ at: i * 0.009 * vary(0.5), gain: 1.1 * 0.8 ** i }));
  const fallAt = 0.27 * vary(0.06);
  let slap = 0;
  let crunch = 0;
  let crunchLow = 0;
  let fall = 0;
  let punchPhase = 0;
  let knockPhase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const n = noise();
    slap += smoothing(900 + 6500 * Math.exp(-t * 60), rate) * (n - slap);
    let v = slap * 2.2 * Math.exp(-t * 38);

    punchPhase += (TAU * (55 + 190 * Math.exp(-t * 24))) / rate;
    v += Math.sin(punchPhase) * 0.9 * Math.exp(-t * 14);
    // 低音が出ないスマホでも打撃に聞こえるようにする中音
    knockPhase += (TAU * (260 + 520 * Math.exp(-t * 45))) / rate;
    v += Math.sin(knockPhase) * 0.75 * Math.exp(-t * 26);

    crunch += smoothing(3400, rate) * (n - crunch);
    crunchLow += smoothing(700, rate) * (n - crunchLow);
    let grit = 0;
    for (const c of cracks) if (t >= c.at) grit += c.gain * Math.exp(-(t - c.at) * 260);
    v += (crunch - crunchLow) * grit * 1.6;

    const f = t - fallAt;
    if (f >= 0) {
      fall += smoothing(650, rate) * (n - fall);
      v += fall * 1.5 * Math.min(1, f * 300) * Math.exp(-f * 24);
    }
    out[i] = v;
  }

  // 仕留めた合図。ヒットストップ(約40ms)が明ける瞬間に鳴らす
  const ding = Math.round(rate * 0.042);
  const partials = [
    { f: 1480, g: 0.5, d: 15 },
    { f: 2217, g: 0.34, d: 19 },
    { f: 3730, g: 0.2, d: 34 },
    { f: 5920, g: 0.12, d: 60 },
  ];
  for (let i = ding; i < out.length; i++) {
    const u = (i - ding) / rate;
    for (const p of partials) out[i] += Math.sin(TAU * p.f * u) * p.g * Math.min(1, u * 1500) * Math.exp(-u * p.d);
  }
  return finish(out, rate, 1.25);
}

export const SHOTS = {
  // 基準。はっきりした破裂に、遊底の音が続く
  ar: {
    seconds: 0.5,
    blast: { ms: 0.55, gain: 1.7 },
    snap: { gain: 1.3, decay: 420 },
    body: { from: 7500, to: 850, close: 55, gain: 3, decay: 27 },
    punch: { from: 330, to: 75, speed: 34, gain: 1, decay: 24 },
    action: [
      { at: 0.034, freq: 1850, gain: 0.2 },
      { at: 0.068, freq: 1320, gain: 0.26 },
    ],
    echoes: [
      { at: 0.021, gain: 0.3, cutoff: 2800 },
      { at: 0.053, gain: 0.2, cutoff: 1700 },
    ],
    tail: { gain: 0.7, decay: 10, cutoff: 2600 },
    drive: 1.5,
  },
  // 軽く乾いた音。毎秒13発なので、短く切って濁りを防ぐ
  smg: {
    seconds: 0.3,
    blast: { ms: 0.34, gain: 1.5 },
    snap: { gain: 1, decay: 520 },
    body: { from: 8200, to: 1300, close: 75, gain: 2.7, decay: 44 },
    punch: { from: 430, to: 120, speed: 48, gain: 0.8, decay: 38 },
    action: [
      { at: 0.022, freq: 2450, gain: 0.24 },
      { at: 0.045, freq: 1750, gain: 0.28 },
    ],
    echoes: [{ at: 0.017, gain: 0.24, cutoff: 3000 }],
    tail: { gain: 0.45, decay: 17, cutoff: 3000 },
    drive: 1.35,
  },
  // 太く重い爆音。0.3秒後にポンプを引く音が入る
  sg: {
    seconds: 0.85,
    blast: { ms: 1.3, gain: 2 },
    snap: { gain: 0.9, decay: 300 },
    body: { from: 5200, to: 480, close: 24, gain: 4.2, decay: 13 },
    punch: { from: 260, to: 48, speed: 20, gain: 1.6, decay: 12 },
    action: [
      { at: 0.31, freq: 980, gain: 0.3 },
      { at: 0.35, freq: 1500, gain: 0.2 },
      { at: 0.46, freq: 1240, gain: 0.38 },
    ],
    echoes: [
      { at: 0.028, gain: 0.4, cutoff: 1900 },
      { at: 0.074, gain: 0.28, cutoff: 1100 },
    ],
    tail: { gain: 1.1, decay: 6.5, cutoff: 1700 },
    drive: 1.9,
  },
  // 鋭い破裂と、遠くまで届く長い響き
  dmr: {
    seconds: 1.1,
    blast: { ms: 0.8, gain: 2.2 },
    snap: { gain: 2, decay: 330 },
    body: { from: 9500, to: 620, close: 32, gain: 3.8, decay: 18 },
    punch: { from: 300, to: 52, speed: 26, gain: 1.4, decay: 15 },
    action: [
      { at: 0.06, freq: 1500, gain: 0.2 },
      { at: 0.115, freq: 1080, gain: 0.26 },
    ],
    echoes: [
      { at: 0.036, gain: 0.34, cutoff: 2600 },
      { at: 0.105, gain: 0.3, cutoff: 1500 },
      { at: 0.21, gain: 0.18, cutoff: 900 },
    ],
    tail: { gain: 1.2, decay: 4.6, cutoff: 2100 },
    drive: 1.8,
  },
  // 敵の銃は、離れて聞こえるよう高音を削り、自分の銃声と混ざらないようにする
  enemy: {
    seconds: 0.42,
    blast: { ms: 0.7, gain: 0.9 },
    snap: { gain: 0.15, decay: 500 },
    body: { from: 2600, to: 600, close: 45, gain: 3, decay: 28 },
    punch: { from: 360, to: 130, speed: 30, gain: 0.7, decay: 27 },
    action: [],
    echoes: [
      { at: 0.029, gain: 0.4, cutoff: 1400 },
      { at: 0.081, gain: 0.26, cutoff: 900 },
    ],
    tail: { gain: 0.9, decay: 10, cutoff: 1300 },
    drive: 1.3,
  },
  sniper: {
    seconds: 1,
    blast: { ms: 0.9, gain: 1.8 },
    snap: { gain: 1.5, decay: 260 },
    body: { from: 6000, to: 520, close: 28, gain: 3.6, decay: 14 },
    punch: { from: 420, to: 64, speed: 24, gain: 1.1, decay: 14 },
    action: [],
    echoes: [
      { at: 0.045, gain: 0.42, cutoff: 1900 },
      { at: 0.13, gain: 0.34, cutoff: 1100 },
    ],
    tail: { gain: 1.4, decay: 5, cutoff: 1500 },
    drive: 1.7,
  },
} satisfies Record<string, ShotSpec>;
