import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { ControlsScene } from './scenes/ControlsScene';
import { LoadoutScene } from './scenes/LoadoutScene';
import { MenuScene } from './scenes/MenuScene';
import { RaidScene } from './scenes/RaidScene';
import { ResultScene } from './scenes/ResultScene';
import { fitCanvas, resolution } from './ui/view';

const parent = document.getElementById('game');

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#0b0d10',
  // キャンバスは端末の実際の画素数で持つ。表示の大きさは index.html の CSS で親要素に合わせる
  scale: {
    mode: Phaser.Scale.NONE,
    width: Math.round((parent?.clientWidth || window.innerWidth) * resolution()),
    height: Math.round((parent?.clientHeight || window.innerHeight) * resolution()),
    autoCenter: Phaser.Scale.NO_CENTER,
  },
  render: {
    antialias: true,
    // 細かい画面では輪郭の段差が見えないので、重いなめらか処理は省く
    antialiasGL: resolution() < 2,
    pixelArt: false,
    roundPixels: true,
    powerPreference: 'high-performance',
  },
  fps: {
    target: 60,
    smoothStep: true,
  },
  physics: {
    default: 'arcade',
    arcade: {
      debug: false,
    },
  },
  input: {
    activePointers: 4,
  },
  scene: [BootScene, MenuScene, ControlsScene, LoadoutScene, RaidScene, ResultScene],
};

const game = new Phaser.Game(config);

// 画面を回した時など、表示の大きさが変わるたびに合わせ直す
if (parent) {
  const fit = () => fitCanvas(game, parent);
  new ResizeObserver(() => game.isBooted && fit()).observe(parent);
  game.events.once(Phaser.Core.Events.READY, fit);
}

// 開発サーバーでだけ、ブラウザのコンソールから状態を確認できるようにする
if (import.meta.env.DEV) Object.assign(window, { game });
