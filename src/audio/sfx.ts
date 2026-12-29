import Phaser from 'phaser';
import { SOUND, type EnemyKind, type WeaponId } from '../config/balance';

/**
 * 効果音は、音源ファイルがあればそれを使い、なければ起動時に波形を計算する。
 * ファイルは src/assets/sfx/ に「音の名前_番号.wav」で置く(例: shotAr_0.wav)。
 * 番号違いを置くと、鳴らすたびに選び分ける。
 */
export const SFX = {
  shotAr: 'sfx_shot_ar',
  shotSmg: 'sfx_shot_smg',
  shotSg: 'sfx_shot_sg',
  shotDmr: 'sfx_shot_dmr',
  shotEnemy: 'sfx_shot_enemy',
  shotSniper: 'sfx_shot_sniper',
  laser: 'sfx_laser',
  rusherDie: 'sfx_rusher_die',
  gruntDie: 'sfx_grunt_die',
  marksmanDie: 'sfx_marksman_die',
  melee: 'sfx_melee',
  shell: 'sfx_shell',
  hit: 'sfx_hit',
  kill: 'sfx_kill',
  wall: 'sfx_wall',
  hurt: 'sfx_hurt',
  reloadStart: 'sfx_reload_start',
  reloadEnd: 'sfx_reload_end',
  empty: 'sfx_empty',
  dryFire: 'sfx_dry_fire',
  charge: 'sfx_charge',
  crateOpen: 'sfx_crate_open',
  pickup: 'sfx_pickup',
  warning: 'sfx_warning',
  alarm: 'sfx_alarm',
  siren: 'sfx_siren',
  gateOpen: 'sfx_gate_open',
  gateClose: 'sfx_gate_close',
  extractTick: 'sfx_extract_tick',
  extracted: 'sfx_extracted',
  timeUp: 'sfx_time_up',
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

/** 敵が倒れる時の声 */
export const DIE_SFX: Record<EnemyKind, SfxName> = {
  grunt: 'gruntDie',
  rusher: 'rusherDie',
  marksman: 'marksmanDie',
};

/** 録音だけで、合成音の代わりがないもの。声の合成は不自然なので、読み込めなければ鳴らさない */
type RecordedOnly = 'gruntDie' | 'rusherDie' | 'marksmanDie';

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

/** 発砲音の型。はじける高音(crack)と、押し出す低音(punch)を重ねる */
function gunshot(
  rate: number,
  crack: { from: number; to: number; close: number; gain: number; decay: number },
  punch: { from: number; to: number; speed: number; gain: number; decay: number },
): Voice {
  const n = filteredNoise(rate, (t) => crack.to + crack.from * Math.exp(-t * crack.close));
  const s = sweep(rate, punch.from, punch.to, punch.speed);
  return (t) => n(t) * crack.gain * Math.exp(-t * crack.decay) + s(t) * punch.gain * Math.exp(-t * punch.decay);
}

/** 複数の音を重ねる */
function mix(gain: number, ...voices: Voice[]): Voice {
  return (t) => gain * voices.reduce((sum, v) => sum + v(t), 0);
}

interface VoiceSpec {
  seconds: number;
  make: (rate: number) => Voice;
}

const VOICES: Record<Exclude<SfxName, RecordedOnly>, VoiceSpec> = {
  shotAr: {
    seconds: 0.24,
    make: (rate) =>
      gunshot(rate, { from: 8000, to: 900, close: 45, gain: 2.1, decay: 26 }, { from: 210, to: 52, speed: 38, gain: 0.9, decay: 20 }),
  },
  // 軽く乾いた音
  shotSmg: {
    seconds: 0.15,
    make: (rate) =>
      gunshot(rate, { from: 9000, to: 1500, close: 60, gain: 1.9, decay: 42 }, { from: 300, to: 95, speed: 50, gain: 0.7, decay: 34 }),
  },
  // 重く長い音
  shotSg: {
    seconds: 0.45,
    make: (rate) =>
      gunshot(rate, { from: 5500, to: 420, close: 22, gain: 2.8, decay: 12 }, { from: 160, to: 36, speed: 22, gain: 1.4, decay: 10 }),
  },
  // 鋭い破裂と、尾を引く響き
  shotDmr: {
    seconds: 0.5,
    make: (rate) => {
      const shot = gunshot(rate, { from: 11000, to: 700, close: 30, gain: 2.6, decay: 18 }, { from: 280, to: 44, speed: 30, gain: 1.2, decay: 13 });
      const tail = filteredNoise(rate, () => 900);
      return (t) => shot(t) + tail(t) * 0.8 * Math.exp(-t * 7);
    },
  },
  shotEnemy: {
    seconds: 0.2,
    make: (rate) =>
      gunshot(rate, { from: 2200, to: 500, close: 40, gain: 2, decay: 30 }, { from: 330, to: 120, speed: 30, gain: 0.5, decay: 28 }),
  },
  shotSniper: {
    seconds: 0.5,
    make: (rate) =>
      gunshot(rate, { from: 7000, to: 600, close: 26, gain: 2.4, decay: 11 }, { from: 420, to: 60, speed: 26, gain: 0.9, decay: 13 }),
  },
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
  kill: {
    seconds: 0.34,
    make: (rate) => {
      const punch = sweep(rate, 260, 48, 26);
      const crunch = filteredNoise(rate, (t) => 700 + 4500 * Math.exp(-t * 30));
      return (t) => {
        const u = t - 0.045;
        const ding = u < 0 ? 0 : (Math.sin(TAU * 1180 * u) + Math.sin(TAU * 1770 * u) * 0.6) * Math.exp(-u * 17) * 0.42;
        return punch(t) * 0.8 * Math.exp(-t * 15) + crunch(t) * 1.4 * Math.exp(-t * 32) + ding;
      };
    },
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
  dryFire: { seconds: 0.06, make: () => click(0, 1500) },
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
  // 脱出ゾーンの警報。割れたブザーを2秒に3回
  siren: {
    seconds: 2,
    make: () => {
      const EVERY = 2 / 3;
      const LENGTH = 0.52;
      const buzz = (t: number, freq: number) => [1, 2, 3, 4, 5, 7].reduce((sum, n) => sum + Math.sin(TAU * freq * n * t) / n, 0);
      return (t) => {
        const u = t % EVERY;
        const level = Math.max(0, Math.min(1, u * 120, (LENGTH - u) * 60));
        return Math.tanh(buzz(t, 311) + buzz(t, 317) * 0.8) * 0.5 * level;
      };
    },
  },
  // 錠が外れ、鉄の扉が滑って、奥で止まる
  gateOpen: {
    seconds: 0.75,
    make: (rate) => {
      const rumble = filteredNoise(rate, (t) => 1500 + 600 * Math.sin(TAU * 19 * t));
      const parts = mix(1, click(0, 520), click(0.03, 900), click(0.42, 420), click(0.45, 700));
      return (t) => parts(t) * 0.8 + rumble(t) * 1.3 * Math.max(0, Math.min(1, (t - 0.04) * 25, (0.44 - t) * 25));
    },
  },
  // 鉄の扉が滑って戻り、0.35秒(EXTRACT.gateSlideMs)で2枚がぶつかって錠がかかる
  gateClose: {
    seconds: 0.75,
    make: (rate) => {
      const rumble = filteredNoise(rate, (t) => 1300 + 1200 * Math.min(1, t / 0.35));
      const slam = filteredNoise(rate, (t) => 700 + 3200 * Math.exp(-Math.max(0, t - 0.35) * 30));
      const parts = mix(1, click(0.35, 380), click(0.36, 620), click(0.47, 900));
      return (t) =>
        parts(t) * 0.8 +
        rumble(t) * 1.2 * Math.max(0, Math.min(1, t * 12, (0.35 - t) * 60)) +
        slam(t) * (t < 0.35 ? 0 : 2 * Math.exp(-(t - 0.35) * 16));
    },
  },
  extractTick: { seconds: 0.2, make: () => mix(0.6, tone(0, 660, 18)) },
  extracted: {
    seconds: 0.95,
    make: () => mix(0.45, tone(0, 523, 6), tone(0.1, 659, 6), tone(0.2, 784, 5), tone(0.32, 1047, 4.5)),
  },
  timeUp: { seconds: 0.9, make: () => mix(0.5, tone(0, 392, 7), tone(0.18, 311, 6), tone(0.38, 233, 5)) },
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

/** 音源ファイルの、キャッシュのキーと URL */
const FILES = Object.entries(
  import.meta.glob<string>('../assets/sfx/*.wav', { eager: true, query: '?url', import: 'default' }),
).map(([path, url]) => ({ key: path.replace(/^.*\/|\.wav$/g, ''), url }));

/** 音ごとの、再生できる波形のキー */
const playable = new Map<SfxName, string[]>();

/** 音源ファイルを読み込む。読めなかったものは、prepareSfx が合成音で補う */
export function loadSfx(scene: Phaser.Scene): void {
  // 回線が詰まっても、音のせいでゲームが始まらないことがないようにする
  scene.load.maxRetries = 0;
  // 分けて読むと、止まった時の待ち時間がその回数だけ延びる
  scene.load.maxParallelDownloads = FILES.length;
  const xhr = { responseType: 'arraybuffer', timeout: SOUND.loadTimeoutMs } as const;
  for (const { key, url } of FILES) scene.load.binary(key, url, undefined, xhr);
}

/**
 * tools/gensfx.py が作る WAV(16bit・モノラル・ヘッダ44バイト)を読む。
 * 圧縮音声の変換はブラウザごとに失敗の仕方が違うので、頼らずに自分で読む
 */
function readWav(ctx: BaseAudioContext, bytes: ArrayBuffer): AudioBuffer | null {
  const HEADER = 44;
  if (bytes.byteLength <= HEADER) return null;
  const view = new DataView(bytes);
  // "data" の並びが決まった位置にあり、16bit モノラルであること
  if (view.getUint32(36) !== 0x64617461 || view.getUint16(22, true) !== 1 || view.getUint16(34, true) !== 16) return null;
  const buffer = ctx.createBuffer(1, (bytes.byteLength - HEADER) >> 1, view.getUint32(24, true));
  const out = buffer.getChannelData(0);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(HEADER + i * 2, true) / 32768;
  return buffer;
}

/** 使える音源ファイルの数。読み込みに失敗しても合成音で鳴るので、画面に出さないと気づけない */
export const soundFiles = { ready: 0, total: FILES.length };

/** 読み込んだファイルを整え、足りない音を合成して、すべての音を鳴らせるようにする */
export function prepareSfx(scene: Phaser.Scene): void {
  // 音声が使えない環境では context がない。その場合は無音で続行する
  if (!(scene.sound instanceof Phaser.Sound.WebAudioSoundManager)) return;
  const ctx = scene.sound.context;
  const rate = ctx.sampleRate;
  const { audio, binary } = scene.cache;

  const recorded: string[] = [];
  for (const { key } of FILES) {
    const bytes: ArrayBuffer | undefined = binary.get(key);
    const buffer = bytes && readWav(ctx, bytes);
    binary.remove(key);
    if (!buffer) continue;
    audio.add(key, buffer);
    recorded.push(key);
  }
  soundFiles.ready = recorded.length;

  for (const name of Object.keys(SFX) as SfxName[]) {
    const files = recorded.filter((key) => key.startsWith(`${name}_`));
    if (files.length > 0) {
      playable.set(name, files);
      continue;
    }
    if (!(name in VOICES)) continue;
    const data = renderVoice(rate, VOICES[name as keyof typeof VOICES]);
    const buffer = ctx.createBuffer(1, data.length, rate);
    buffer.getChannelData(0).set(data);
    audio.add(SFX[name], buffer);
    playable.set(name, [SFX[name]]);
  }
}

function renderVoice(rate: number, { seconds, make }: VoiceSpec): Float32Array {
  const data = new Float32Array(Math.ceil(rate * seconds));
  const voice = make(rate);
  const fade = rate * 0.008;
  for (let i = 0; i < data.length; i++) {
    // tanh で潰して音圧を稼ぎ、末尾はノイズが乗らないよう絞る
    data[i] = Math.tanh(voice(i / rate) * 1.4) * Math.min(1, (data.length - i) / fade);
  }
  return data;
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
  /** 鳴らし始めるまでの秒数 */
  delay?: number;
}

/** 音ごとの、最後に鳴らした時刻と波形 */
const lastPlayed = new Map<SfxName, { at: number; key: string }>();

export function playSfx(scene: Phaser.Scene, name: SfxName, { gain = 1, detune, pan = 0, delay = 0 }: PlayOptions = {}): void {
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
    delay,
  });
}

/** 鳴っている途中の音を止める */
export function stopSfx(scene: Phaser.Scene, name: SfxName): void {
  for (const key of playable.get(name) ?? []) scene.sound.stopByKey(key);
}
