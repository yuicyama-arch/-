# SCRAP RAID(仮題)

見下ろし型ツインスティック PvE 脱出シューター。スマホブラウザ(横持ち)向け。

## 公開URL(スマホで開く)

https://yuicyama-arch.github.io/-/

`main` に push すると GitHub Actions が自動でビルドし GitHub Pages に配信します。
初回のみ、リポジトリの **Settings → Pages → Source を「GitHub Actions」** に設定してください。

## 開発

```sh
npm install
npm run dev      # http://<PCのIP>:5173 をスマホで開く(同じWi‑Fi)
npm run build    # 型チェック + dist/ 生成
```

## 進行状況

- [x] M1 操作の土台: 横持ちレイアウト、左スティック移動、右スティック照準+照準線、壁衝突、茂み透明化
- [x] M2 撃ち味の初版: AR(反動・リロード)、グラント小隊、ヒット演出、効果音
- [x] M3 コアループ完成: 3分タイマー、クレートと物資、脱出ゾーンと増援、リザルト、軽ロスト
- [x] M4 拡充: 武器4種と選択画面、敵3種、タップで自動照準射撃
- [x] M5 メタ進行: 武器の解放と強化、倉庫、セーブ
- [x] M6 ポリッシュ: 難易度曲線、初回チュートリアル、効果音の仕上げ、起動まわり(実機確認待ち)
- [x] レベル制: 脱出成功ごとにレベルが上がり、敵が強くなる(全30レベル。実機確認待ち)
- [ ] スキン: 端末の画素数に合わせた描画、自機・敵3種・AR の画像、走る動き(残りの銃は画像待ち。実機確認待ち)

仕様は [CLAUDE.md](./CLAUDE.md) を参照。バランス数値は `src/config/balance.ts`、マップは `src/data/map01.json`(`node tools/genmap.mjs` で再生成)。
