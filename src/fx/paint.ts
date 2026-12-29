import Phaser from 'phaser';
import { TEX_SCALE } from '../ui/view';
import { setGameSize } from '../world/bake';
import { TEX } from '../world/Textures';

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
