# キャラと銃の画像

`tools/genchars.py` が立体の模型を組み立てて描き出し、`tools/packchars.py` がまとめる。模型も材質もこのリポジトリのプログラムで作っていて、外から取ってきた素材は使っていない。元のデザインは、開発者が用意した4体の絵(2026-12-28)。

| ファイル | 中身 |
|---|---|
| player.webp など4枚 | キャラごとの上半身・脚・上半身の影・スカーフ |
| player_aim.webp など3枚 | 銃を持ち上げて照準器をのぞく構え。1が持ち上げる途中、2がのぞく構え |
| steps.webp | 脚の影。どのキャラも同じ形なので、1組を使い回す |
| gun_(武器).webp、gun_(武器)_aim.webp | 自機の銃。体に隠れる所は抜いてある |
| sheet.json | 絵の場所と、関節・銃口の位置(弾の当たり判定に使う) |

- 上半身と銃は32方向(鬼は、棍棒の構え4つ×16方向)、脚と脚の影は16方向×19コマ(構え・歩き8・走り10)
- `packchars.py` は、作業フォルダにある絵の分だけを差し替える。一部だけ描き直してもよい(同じ画像に入る絵は、そろえて描く)
- 見る角度は真上から35度手前。光の向きは `genchars.py` の `SUN`。マップの影と合わせる
- 模型を直したら、全部の部品を描き直す(4並列で約1時間)。関節の位置も一緒に書き出されるので、当たり判定は自動で合う

作り直す手順:

```
python tools/genchars.py <作業フォルダ> player body gun scarf shadow steps legs icons milcrate
python tools/genchars.py <作業フォルダ> player aim:1 aim:2          # のぞく構え。grunt と marksman も同じ
python tools/genchars.py <作業フォルダ> grunt body shadow legs      # rusher と marksman も同じ
python3 tools/packchars.py <作業フォルダ>
```
