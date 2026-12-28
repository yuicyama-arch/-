import Phaser from 'phaser';
import { SOUND, type WeaponId } from '../config/balance';
import { renderKill, renderShot, SHOTS } from './gunfire';

/**
 * 効果音は起動時に波形を計算し、Phaser の音声キャッシュへ登録する。
 * 音源ファイルに差し替える時は、同じキー名で load.audio すればよい(合成側は登録済みのキーを飛ばす)。
 */
export const SFX = {
  shotAr: 'sfx_shot_ar',
  shotSmg: 'sfx_shot_smg',
  shotSg: 'sfx_shot_sg',
  shotDmr: 'sfx_shot_dmr',
  shotEnemy: 'sfx_shot_enemy',
  shotSniper: 'sfx_shot_sniper',
  laser: 'sfx_laser',
  rusherCry: 'sfx_rusher_cry',
  melee: 'sfx_melee',
  shell: 'sfx_shell',
  hit: 'sfx_hit',
  kill: 'sfx_kill',
  wall: 'sfx_wall',
  hurt: 'sfx_hurt',
  reloadStart: 'sfx_reload_start',
  reloadEnd: 'sfx_reload_end',
  empty: 'sfx_empty',
  charge: 'sfx_charge',
  crateOpen: 'sfx_crate_open',
  pickup: 'sfx_pickup',
  warning: 'sfx_warning',
  alarm: 'sfx_alarm',
  extractTick: 'sfx_extract_tick',
  extracted: 'sfx_extracted',
  timeUp: 'sfx_time_up',
  heartbeat: 'sfx_heartbeat',
  count: 'sfx_count',
  upgrade: 'sfx_upgrade',
  unlock: 'sfx_unlock',
  tap: 'sfx_tap',
  deploy: 'sfx_deploy',
} as const;

export type SfxName = keyof typeof SFX;

/** 武器ごとの発砲音 */
export const SHOT_SFX: Record<WeaponId, SfxName> = {
  ar_rhino: 'shotAr',
  smg_hornet: 'shotSmg',
  sg_bulldog: 'shotSg',
  dmr_heron: 'shotDmr',
};

/** 時刻 t(秒)の波形を返す関数。フィルタの状態を持つので、音ごとに作り直す */
type Voice = (t: number) => number;

const TAU = Math.PI * 2;
const noise = (): number => Math.random() * 2 - 1;

/** 時間とともに暗くなるノイズ。cutoff(t) は Hz */
function filteredNoise(rate: number, cutoff: (t: number) => number): Voice {
  let y = 0;
  return (t) => {
    y += (1 - Math.exp((-TAU * cutoff(t)) / rate)) * (noise() - y);
    return y;
  };
}

/** from から to へ指数的に下がる正弦波(低音の押し出し) */
function sweep(rate: number, from: number, to: number, speed: number): Voice {
  let phase = 0;
  return (t) => {
    phase += (TAU * (to + (from - to) * Math.exp(-t * speed))) / rate;
    return Math.sin(phase);
  };
}

/** 指定時刻に鳴る金属的なクリック(リロード音の部品) */
function click(at: number, freq: number): Voice {
  return (t) => {
    const u = t - at;
    if (u < 0) return 0;
    return (Math.sin(TAU * freq * u) * 0.5 + noise() * 0.5) * Math.exp(-u * 130);
  };
}

/** 指定時刻から鳴る、減衰する音階(お知らせ音の部品) */
function tone(at: number, freq: number, decay: number): Voice {
  return (t) => {
    const u = t - at;
    if (u < 0) return 0;
    return (Math.sin(TAU * freq * u) + Math.sin(TAU * freq * 2 * u) * 0.25) * Math.min(1, u * 400) * Math.exp(-u * decay);
  };
}

/** 複数の音を重ねる */
function mix(gain: number, ...voices: Voice[]): Voice {
  return (t) => gain * voices.reduce((sum, v) => sum + v(t), 0);
}

/** 銃声とキル音は、機械的な繰り返しに聞こえないよう、少しずつ違う波形を何通りか作っておく */
const TAKES = {
  shotAr: (rate) => renderShot(rate, SHOTS.ar),
  shotSmg: (rate) => renderShot(rate, SHOTS.smg),
  shotSg: (rate) => renderShot(rate, SHOTS.sg),
  shotDmr: (rate) => renderShot(rate, SHOTS.dmr),
  shotEnemy: (rate) => renderShot(rate, SHOTS.enemy),
  shotSniper: (rate) => renderShot(rate, SHOTS.sniper),
  kill: renderKill,
} satisfies Partial<Record<SfxName, (rate: number) => Float32Array>>;
const TAKE_COUNT = 4;

const VOICES: Record<Exclude<SfxName, keyof typeof TAKES>, { seconds: number; make: (rate: number) => Voice }> = {
  // 予告線: 発砲に向けて高くなる
  laser: {
    seconds: 1.1,
    make: (rate) => {
      let phase = 0;
      return (t) => {
        phase += (TAU * (520 + 620 * t * t)) / rate;
        return Math.sin(phase) * 0.45 * Math.min(1, t * 20) * (0.55 + 0.45 * Math.sin(TAU * (8 + 10 * t) * t));
      };
    },
  },
  rusherCry: {
    seconds: 0.4,
    make: (rate) => {
      const growl = sweep(rate, 240, 95, 7);
      const breath = filteredNoise(rate, () => 1300);
      return (t) => (growl(t) * (0.7 + 0.3 * Math.sin(TAU * 38 * t)) + breath(t) * 0.8) * Math.min(1, t * 40) * Math.exp(-t * 7);
    },
  },
  melee: {
    seconds: 0.22,
    make: (rate) => {
      const swish = filteredNoise(rate, (t) => 600 + 5000 * Math.exp(-(((t - 0.05) * 28) ** 2)));
      return (t) => swish(t) * 1.7 * Math.exp(-t * 16);
    },
  },
  shell: {
    seconds: 0.12,
    make: () => {
      const a = click(0, 480);
      const b = click(0.04, 820);
      return (t) => a(t) + b(t) * 0.7;
    },
  },
  hit: {
    seconds: 0.07,
    make: () => (t) =>
      (Math.sin(TAU * 1750 * t) * 0.6 + Math.sin(TAU * 2630 * t) * 0.3 + noise() * 0.25 * Math.exp(-t * 300)) * Math.exp(-t * 70),
  },
  wall: {
    seconds: 0.06,
    make: (rate) => {
      const chip = filteredNoise(rate, () => 5200);
      return (t) => chip(t) * 1.6 * Math.exp(-t * 85);
    },
  },
  hurt: {
    seconds: 0.24,
    make: (rate) => {
      const thud = sweep(rate, 170, 46, 20);
      // 低音だけではスマホのスピーカーで聞こえないので、中音の打撃を重ねる
      const smack = sweep(rate, 760, 300, 24);
      const slap = filteredNoise(rate, () => 2400);
      return (t) => thud(t) * 0.7 * Math.exp(-t * 15) + smack(t) * 0.55 * Math.exp(-t * 20) + slap(t) * 1.6 * Math.exp(-t * 34);
    },
  },
  reloadStart: {
    seconds: 0.2,
    make: () => {
      const a = click(0, 900);
      const b = click(0.09, 620);
      return (t) => a(t) * 0.7 + b(t);
    },
  },
  reloadEnd: {
    seconds: 0.22,
    make: () => {
      const a = click(0, 700);
      const b = click(0.075, 1250);
      return (t) => a(t) * 0.8 + b(t) * 1.1;
    },
  },
  empty: { seconds: 0.06, make: () => click(0, 1500) },
  // ため: 0.2秒かけて音が上がる
  charge: {
    seconds: 0.2,
    make: (rate) => {
      let phase = 0;
      return (t) => {
        phase += (TAU * (380 + 4200 * t)) / rate;
        return Math.sin(phase) * 0.6 * Math.min(1, t * 9);
      };
    },
  },
  crateOpen: {
    seconds: 0.3,
    make: (rate) => {
      const creak = filteredNoise(rate, (t) => 500 + 2500 * Math.exp(-t * 14));
      const latch = click(0, 520);
      const lid = click(0.1, 300);
      return (t) => latch(t) + lid(t) + creak(t) * 1.2 * Math.exp(-t * 14);
    },
  },
  pickup: { seconds: 0.12, make: () => mix(0.6, tone(0, 880, 32), tone(0.03, 1320, 34)) },
  warning: { seconds: 0.18, make: () => mix(0.6, tone(0, 980, 16), tone(0.07, 980, 18)) },
  alarm: {
    seconds: 0.95,
    make: () => mix(0.5, tone(0, 620, 6), tone(0.16, 465, 6), tone(0.42, 620, 6), tone(0.58, 465, 6)),
  },
  extractTick: { seconds: 0.2, make: () => mix(0.6, tone(0, 660, 18)) },
  extracted: {
    seconds: 0.95,
    make: () => mix(0.45, tone(0, 523, 6), tone(0.1, 659, 6), tone(0.2, 784, 5), tone(0.32, 1047, 4.5)),
  },
  timeUp: { seconds: 0.9, make: () => mix(0.5, tone(0, 392, 7), tone(0.18, 311, 6), tone(0.38, 233, 5)) },
  heartbeat: {
    // ドクン、の2拍。ループ再生するので長さが1周期になる
    seconds: 0.62,
    make: (rate) => {
      const lub = sweep(rate, 95, 42, 22);
      // 低音だけではスマホのスピーカーで聞こえないので、300Hz 前後の打音を重ねる
      const beat = (u: number) =>
        u < 0 ? 0 : lub(u) * 0.7 * Math.exp(-u * 17) + (Math.sin(TAU * 310 * u) + Math.sin(TAU * 465 * u) * 0.5) * 0.6 * Math.min(1, u * 300) * Math.exp(-u * 32);
      return (t) => beat(t) + beat(t - 0.17) * 0.7;
    },
  },
  count: { seconds: 0.05, make: () => mix(0.6, tone(0, 1500, 80)) },
  // 強化: 金具を締める音のあとに、短く上がる
  upgrade: { seconds: 0.42, make: () => mix(0.5, click(0, 1900), click(0.07, 2400), tone(0.12, 659, 12), tone(0.19, 988, 10)) },
  tap: { seconds: 0.05, make: () => mix(0.6, click(0, 1300)) },
  // 出撃: 銃を構える2つの金属音
  deploy: { seconds: 0.3, make: () => mix(0.8, click(0, 1000), click(0.02, 1700), click(0.13, 1300), click(0.15, 2300)) },
  unlock: {
    seconds: 0.85,
    make: () => mix(0.45, click(0, 1200), tone(0.05, 440, 8), tone(0.14, 659, 7), tone(0.23, 880, 6), tone(0.33, 1319, 5)),
  },
};

/** 音ごとの、再生できる波形のキー */
const playable = new Map<SfxName, string[]>();

export function generateSfx(scene: Phaser.Scene): void {
  // 音声が使えない環境では context がない。その場合は無音で続行する
  if (!(scene.sound instanceof Phaser.Sound.WebAudioSoundManager)) return;
  const ctx = scene.sound.context;
  const rate = ctx.sampleRate;
  const { audio } = scene.cache;
  const add = (key: string, data: Float32Array) => {
    const buffer = ctx.createBuffer(1, data.length, rate);
    buffer.getChannelData(0).set(data);
    audio.add(key, buffer);
  };

  for (const [name, render] of Object.entries(TAKES) as [SfxName, (rate: number) => Float32Array][]) {
    const keys = Array.from({ length: TAKE_COUNT }, (_, i) => `${SFX[name]}_${i}`);
    for (const key of keys) if (!audio.exists(key)) add(key, render(rate));
    playable.set(name, keys);
  }

  for (const [name, { seconds, make }] of Object.entries(VOICES) as [SfxName, { seconds: number; make: (rate: number) => Voice }][]) {
    const key = SFX[name];
    playable.set(name, [key]);
    if (audio.exists(key)) continue;
    const data = new Float32Array(Math.ceil(rate * seconds));
    const voice = make(rate);
    const fade = rate * 0.008;
    for (let i = 0; i < data.length; i++) {
      // tanh で潰して音圧を稼ぎ、末尾はノイズが乗らないよう絞る
      data[i] = Math.tanh(voice(i / rate) * 1.4) * Math.min(1, (data.length - i) / fade);
    }
    add(key, data);
  }
}

/**
 * 銃声や爆ぜる音が重なった時に、音が割れないようにする。
 * 小さい音には手を加えず、大きすぎる分だけを丸める。遅延は増えない。
 */
export function softenPeaks(scene: Phaser.Scene): void {
  if (!(scene.sound instanceof Phaser.Sound.WebAudioSoundManager)) return;
  const { context: ctx, masterVolumeNode: master } = scene.sound;
  // WaveShaper は ±1 の範囲しか受け取れないので、いったん縮めてから通す
  const range = 4;
  const knee = SOUND.softClipFrom;
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const v = ((i / (curve.length - 1)) * 2 - 1) * range;
    const over = Math.abs(v) - knee;
    curve[i] = over <= 0 ? v : Math.sign(v) * (knee + (1 - knee) * Math.tanh(over / (1 - knee)));
  }
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve;
  const shrink = ctx.createGain();
  shrink.gain.value = 1 / range;
  master.disconnect();
  master.connect(shrink).connect(shaper).connect(ctx.destination);
}

export interface PlayOptions {
  /** 音量の倍率(距離による減衰など) */
  gain?: number;
  /** 音程(セント)。省略時は毎回少しばらつかせる */
  detune?: number;
  /** 左右の位置。-1 が左端、1 が右端 */
  pan?: number;
}

/** 音ごとの、最後に鳴らした時刻と波形 */
const lastPlayed = new Map<SfxName, { at: number; key: string }>();

export function playSfx(scene: Phaser.Scene, name: SfxName, { gain = 1, detune, pan = 0 }: PlayOptions = {}): void {
  const keys = playable.get(name);
  if (gain <= 0 || !keys) return;
  const last = lastPlayed.get(name);
  const now = performance.now();
  if (last && now - last.at < SOUND.minGapMs) return;
  // 同じ波形が続くと機械的に聞こえるので、直前とは違うものを選ぶ
  const fresh = keys.filter((k) => k !== last?.key);
  const key = Phaser.Utils.Array.GetRandom(fresh.length > 0 ? fresh : keys);
  lastPlayed.set(name, { at: now, key });
  scene.sound.play(key, {
    volume: SOUND[name] * gain,
    detune: detune ?? (Math.random() * 2 - 1) * SOUND.detune,
    pan,
  });
}

/** 鳴らし続ける音。返り値を stop / destroy で止める。音声が使えなければ null */
export function createLoop(scene: Phaser.Scene, name: SfxName): Phaser.Sound.BaseSound | null {
  const key = SFX[name];
  if (!scene.cache.audio.exists(key)) return null;
  return scene.sound.add(key, { loop: true, volume: SOUND[name] });
}
