import Phaser from 'phaser';
import { SOUND } from '../config/balance';

/**
 * 効果音は起動時に波形を計算し、Phaser の音声キャッシュへ登録する。
 * 音源ファイルに差し替える時は、同じキー名で load.audio すればよい(合成側は登録済みのキーを飛ばす)。
 */
export const SFX = {
  shotAr: 'sfx_shot_ar',
  shotEnemy: 'sfx_shot_enemy',
  hit: 'sfx_hit',
  kill: 'sfx_kill',
  wall: 'sfx_wall',
  hurt: 'sfx_hurt',
  reloadStart: 'sfx_reload_start',
  reloadEnd: 'sfx_reload_end',
} as const;

export type SfxName = keyof typeof SFX;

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

const VOICES: Record<SfxName, { seconds: number; make: (rate: number) => Voice }> = {
  shotAr: {
    seconds: 0.24,
    make: (rate) => {
      const crack = filteredNoise(rate, (t) => 900 + 8000 * Math.exp(-t * 45));
      const punch = sweep(rate, 210, 52, 38);
      return (t) => crack(t) * 2.1 * Math.exp(-t * 26) + punch(t) * 0.9 * Math.exp(-t * 20);
    },
  },
  shotEnemy: {
    seconds: 0.2,
    make: (rate) => {
      const body = filteredNoise(rate, (t) => 500 + 2200 * Math.exp(-t * 40));
      const punch = sweep(rate, 330, 120, 30);
      return (t) => body(t) * 2 * Math.exp(-t * 30) + punch(t) * 0.5 * Math.exp(-t * 28);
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
      const slap = filteredNoise(rate, () => 1100);
      return (t) => thud(t) * Math.exp(-t * 15) + slap(t) * 1.8 * Math.exp(-t * 38);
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
};

export function generateSfx(scene: Phaser.Scene): void {
  // 音声が使えない環境では context がない。その場合は無音で続行する
  if (!(scene.sound instanceof Phaser.Sound.WebAudioSoundManager)) return;
  const ctx = scene.sound.context;
  const rate = ctx.sampleRate;

  for (const name of Object.keys(VOICES) as SfxName[]) {
    const key = SFX[name];
    if (scene.cache.audio.exists(key)) continue;
    const { seconds, make } = VOICES[name];
    const buffer = ctx.createBuffer(1, Math.ceil(rate * seconds), rate);
    const data = buffer.getChannelData(0);
    const voice = make(rate);
    const fade = rate * 0.008;
    for (let i = 0; i < data.length; i++) {
      // tanh で潰して音圧を稼ぎ、末尾はノイズが乗らないよう絞る
      data[i] = Math.tanh(voice(i / rate) * 1.4) * Math.min(1, (data.length - i) / fade);
    }
    scene.cache.audio.add(key, buffer);
  }
}

/** gain は音量の倍率(距離による減衰など) */
export function playSfx(scene: Phaser.Scene, name: SfxName, gain = 1): void {
  const key = SFX[name];
  if (gain <= 0 || !scene.cache.audio.exists(key)) return;
  scene.sound.play(key, {
    volume: SOUND[name] * gain,
    detune: (Math.random() * 2 - 1) * SOUND.detune,
  });
}
