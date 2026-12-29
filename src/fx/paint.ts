import Phaser from 'phaser';
import { TEX_SCALE } from '../ui/view';
import { setGameSize } from '../world/bake';
import { GATE_ART, TEX, VOID_COLOR, YARD } from '../world/Textures';

type Ctx = CanvasRenderingContext2D;
/** [中心からの割合(0〜1), 色] の並び */
type Stops = readonly (readonly [number, string])[];

/** 炎・光・火花・煙・弾痕の画像を描く。グラデーションが要るので、図形ではなく canvas に描く */
export function paintFx(textures: Phaser.Textures.TextureManager): void {
  const rnd = new Phaser.Math.RandomDataGenerator(['fx']);

  // 発砲炎。左端が銃口で、右へ噴き出す
  paint(textures, TEX.muzzle, 60, 44, (c) => {
    c.globalCompositeOperation = 'lighter';
    blob(c, 16, 22, 26, 16, [[0, 'rgba(255,150,40,.75)'], [0.5, 'rgba(255,96,16,.4)'], [1, 'rgba(200,40,0,0)']]);
    // 前へ伸びる炎の舌
    for (let i = 0; i < 13; i++) {
      const spread = rnd.realInRange(-1, 1);
      const length = rnd.realInRange(18, 50) * (1 - Math.abs(spread) * 0.45);
      const angle = spread * 0.62;
      c.save();
      c.translate(3, 22);
      c.rotate(angle);
      blob(c, length * 0.45, 0, length * 0.55, rnd.realInRange(2.2, 4.6), [[0, 'rgba(255,214,120,.8)'], [0.45, 'rgba(255,140,36,.55)'], [1, 'rgba(255,70,0,0)']]);
      c.restore();
    }
    // 銃口の横から抜ける短い炎
    for (const side of [-1, 1]) {
      c.save();
      c.translate(5, 22);
      c.rotate(side * 1.15);
      blob(c, 8, 0, 11, 3, [[0, 'rgba(255,200,100,.8)'], [1, 'rgba(255,90,0,0)']]);
      c.restore();
    }
    blob(c, 12, 22, 17, 8, [[0, 'rgba(255,255,240,1)'], [0.45, 'rgba(255,236,170,.9)'], [1, 'rgba(255,170,50,0)']]);
  });

  // 床や壁に当たる、炎の照り返し
  paint(textures, TEX.glow, 128, 128, (c) => blob(c, 64, 64, 64, 64, [[0, 'rgba(255,190,110,.9)'], [0.25, 'rgba(255,150,64,.5)'], [0.6, 'rgba(255,110,30,.14)'], [1, 'rgba(255,90,20,0)']]));
  paint(textures, TEX.killFlash, 128, 128, (c) => blob(c, 64, 64, 64, 64, [[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,.75)'], [0.7, 'rgba(255,255,255,.2)'], [1, 'rgba(255,255,255,0)']]));

  // 火花。右へ飛ぶ細い筋で、先ほど明るい
  paint(textures, TEX.spark, 14, 4, (c) => {
    blob(c, 8, 2, 6, 1.7, [[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,.8)'], [1, 'rgba(255,255,255,0)']]);
    blob(c, 11, 2, 2.6, 2, [[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]);
  });

  paint(textures, TEX.smoke, 64, 64, (c) => {
    for (let i = 0; i < 26; i++) {
      const a = rnd.realInRange(0, Math.PI * 2);
      const d = Math.sqrt(rnd.frac()) * 18;
      const r = rnd.realInRange(8, 16);
      const v = rnd.integerInRange(120, 176);
      blob(c, 32 + Math.cos(a) * d, 32 + Math.sin(a) * d, r, r, [[0, `rgba(${v},${v - 4},${v - 10},.2)`], [1, `rgba(${v},${v},${v},0)`]]);
    }
  });

  // 薬莢。上から光が当たった真鍮の筒
  paint(textures, TEX.casing, 8, 4, (c) => {
    const g = c.createLinearGradient(0, 0.4, 0, 3.6);
    for (const [at, color] of [[0, '#8a5a1c'], [0.35, '#ffe39a'], [0.6, '#c88a30'], [1, '#4e2f0c']] as const) g.addColorStop(at, color);
    c.fillStyle = g;
    c.fillRect(0.5, 0.5, 7, 3);
    c.fillStyle = 'rgba(40,22,6,.7)';
    c.fillRect(1.6, 0.5, 0.6, 3);
  });

  // 弾痕。えぐれた黒い穴と、まわりの欠けとひび
  paint(textures, TEX.hole, 16, 16, (c) => {
    blob(c, 8, 8, 7, 7, [[0, 'rgba(10,10,12,.7)'], [0.5, 'rgba(20,20,22,.4)'], [1, 'rgba(30,30,32,0)']]);
    c.strokeStyle = 'rgba(12,12,14,.7)';
    c.lineWidth = 0.6;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rnd.realInRange(-0.3, 0.3);
      const r = rnd.realInRange(4.5, 7.5);
      c.beginPath();
      c.moveTo(8 + Math.cos(a) * 2, 8 + Math.sin(a) * 2);
      c.lineTo(8 + Math.cos(a + 0.2) * r * 0.6, 8 + Math.sin(a + 0.2) * r * 0.6);
      c.lineTo(8 + Math.cos(a) * r, 8 + Math.sin(a) * r);
      c.stroke();
    }
    blob(c, 7.4, 7.2, 3.6, 3.4, [[0, 'rgba(210,204,190,.0)'], [0.75, 'rgba(210,204,190,.5)'], [1, 'rgba(210,204,190,0)']]);
    blob(c, 8, 8, 2.6, 2.6, [[0, 'rgba(4,4,6,1)'], [0.7, 'rgba(4,4,6,.95)'], [1, 'rgba(4,4,6,0)']]);
  });
}

/** 脱出の扉。壁の留め金と同じ鉄に、黄と黒の注意の縞を入れる。片側だけ描き、もう片側は裏返して使う */
export function paintGate(textures: Phaser.Textures.TextureManager): void {
  const { size, face, height, thickness } = GATE_ART;
  const rnd = new Phaser.Math.RandomDataGenerator(['gate']);

  const wide = (c: Ctx) => {
    steel(c, 0, 0, size, face, ['#8b8d8c', '#5f6263'], rnd);
    steel(c, 0, face, size, height - face, ['#4a4d50', '#25272b'], rnd);
    hazard(c, 0, face + 6, size, 12);
    // 補強の桟と鋲
    for (const x of [4, 34]) {
      steel(c, x, face, 7, height - face, ['#6d7072', '#36393d'], rnd);
      for (const y of [face + 3, face + 23, height - 6]) rivet(c, x + 3.5, y);
    }
    for (const x of [8, 24, 40, 56]) rivet(c, x, face / 2);
    // 手前の角の光と、足元の暗がり
    c.fillStyle = 'rgba(214,214,206,.55)';
    c.fillRect(0, face - 1, size, 1.2);
    c.fillStyle = 'rgba(0,0,0,.45)';
    c.fillRect(0, height - 4, size, 4);
    seam(c, size - 2, 0, 2, height);
  };
  paint(textures, TEX.gateWide, size, height, wide);

  paint(textures, TEX.gateTall, size, size, (c) => {
    const x = (size - thickness) / 2;
    steel(c, x, 0, thickness, size, ['#8b8d8c', '#5a5d5f'], rnd);
    hazard(c, x + 13, 0, thickness - 26, size);
    for (const y of [10, 26, 42, 58]) for (const rx of [x + 6, x + thickness - 6]) rivet(c, rx, y);
    c.fillStyle = 'rgba(224,224,216,.5)';
    c.fillRect(x, 0, 1.2, size);
    c.fillStyle = 'rgba(0,0,0,.5)';
    c.fillRect(x + thickness - 1.5, 0, 1.5, size);
    seam(c, x, size - 2, thickness, 2);
  });

  // 外の地面と、そこを歩く自機を、扉から離れるほど闇に沈める。扉は、Wide では上の端、Tall では左の端にある
  const across = (YARD.side * 2 + 2) * size;
  const deep = YARD.deep * size;
  const [litAcross, litDeep] = YARD.lit;
  const fade = (w: number, h: number, x: number, y: number, rx: number, ry: number) => (c: Ctx) => {
    c.fillStyle = VOID_COLOR;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'destination-out';
    blob(c, x, y, rx, ry, [[0, 'rgba(0,0,0,1)'], [0.2, 'rgba(0,0,0,.95)'], [0.6, 'rgba(0,0,0,.45)'], [1, 'rgba(0,0,0,0)']]);
  };
  paint(textures, TEX.yardFadeWide, across, deep, fade(across, deep, across / 2, 0, litAcross, litDeep));
  paint(textures, TEX.yardFadeTall, deep, across, fade(deep, across, 0, across / 2, litDeep, litAcross));
}

/** 上から下へ暗くなる鉄板。擦り傷と錆を散らす */
function steel(c: Ctx, x: number, y: number, w: number, h: number, [light, dark]: readonly [string, string], rnd: Phaser.Math.RandomDataGenerator): void {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  const g = c.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
  for (let i = 0; i < (w * h) / 60; i++) {
    const r = rnd.realInRange(1, 5);
    const color = rnd.frac() < 0.3 ? '110,66,34' : rnd.frac() < 0.5 ? '20,20,22' : '200,200,192';
    blob(c, x + rnd.frac() * w, y + rnd.frac() * h, r, r * rnd.realInRange(0.3, 1), [[0, `rgba(${color},.22)`], [1, `rgba(${color},0)`]]);
  }
  c.restore();
}

/** 黄と黒の斜めの縞 */
function hazard(c: Ctx, x: number, y: number, w: number, h: number): void {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.fillStyle = 'rgba(24,22,18,.9)';
  c.fillRect(x, y, w, h);
  c.fillStyle = 'rgba(206,154,44,.88)';
  const step = 16;
  for (let i = -Math.ceil(h / step) - 1; i * step < w + step; i++) {
    const left = x + i * step;
    c.beginPath();
    c.moveTo(left, y + h);
    c.lineTo(left + h, y);
    c.lineTo(left + h + step / 2, y);
    c.lineTo(left + step / 2, y + h);
    c.fill();
  }
  c.restore();
}

function rivet(c: Ctx, x: number, y: number): void {
  blob(c, x + 0.4, y + 0.5, 2, 2, [[0, 'rgba(0,0,0,.7)'], [1, 'rgba(0,0,0,0)']]);
  blob(c, x, y, 1.5, 1.5, [[0, 'rgba(214,214,206,1)'], [0.7, 'rgba(140,142,142,1)'], [1, 'rgba(90,92,94,0)']]);
}

/** 2枚の扉の合わせ目 */
function seam(c: Ctx, x: number, y: number, w: number, h: number): void {
  c.fillStyle = 'rgba(6,6,8,.9)';
  c.fillRect(x, y, w, h);
}

function paint(textures: Phaser.Textures.TextureManager, key: string, w: number, h: number, draw: (c: Ctx) => void): void {
  const out = textures.createCanvas(key, w * TEX_SCALE, h * TEX_SCALE);
  if (!out) return;
  const c = out.getContext();
  c.scale(TEX_SCALE, TEX_SCALE);
  draw(c);
  out.refresh();
  setGameSize(out, w, h);
}

/** 中心から外へ色が変わる、だ円 */
function blob(c: Ctx, x: number, y: number, rx: number, ry: number, stops: Stops): void {
  c.save();
  c.translate(x, y);
  c.scale(rx, ry);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [at, color] of stops) g.addColorStop(at, color);
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, 1, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
