import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { ControlsScene } from './scenes/ControlsScene';
import { LoadoutScene } from './scenes/LoadoutScene';
import { MenuScene } from './scenes/MenuScene';
import { RaidScene } from './scenes/RaidScene';
import { ResultScene } from './scenes/ResultScene';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#0b0d10',
  // 端末の画面サイズにそのまま合わせる(横持ち前提)
  scale: {
    mode: Phaser.Scale.RESIZE,
    width: '100%',
    height: '100%',
    autoCenter: Phaser.Scale.NO_CENTER,
  },
  render: {
    antialias: true,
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

// Phaser は、画面を回した時に1つ前の向きの大きさのまま止まることがある(3.90 で確認)。
// 実際の表示の大きさと食い違っていたら、合わせ直す
const parent = document.getElementById('game');
if (parent) {
  new ResizeObserver(() => {
    const { scale } = game;
    if (!game.isBooted || (scale.width === parent.clientWidth && scale.height === parent.clientHeight)) return;
    scale.getParentBounds();
    scale.refresh();
  }).observe(parent);
}

// 開発サーバーでだけ、ブラウザのコンソールから状態を確認できるようにする
if (import.meta.env.DEV) Object.assign(window, { game });
