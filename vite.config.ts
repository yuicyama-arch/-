import { defineConfig } from 'vite';

// GitHub Pages はリポジトリ名のサブパスで配信されるため、
// ビルド時に環境変数 BASE_PATH で base を差し替えられるようにしておく。
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    // 容量の大半を占める Phaser を分け、更新のたびに読み込み直さずに済むようにする
    chunkSizeWarningLimit: 1400,
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'phaser', test: /node_modules[\\/]phaser/ }] } },
    },
  },
  server: {
    port: 5173,
  },
});
