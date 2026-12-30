# 箱と、武器選択の画面の銃の画像

`画像のキー名.png` を置くと、`src/world/Textures.ts` で描いている図形の代わりに使われる。読み込めなければ図形で表示する。背景は透明で、6画素がゲーム内の 1px になる。

| ファイル | 使い道 | 出どころ |
|---|---|---|
| gun_ar.png | 武器選択の画面の AR ライノ | 開発者が Gemini で生成した絵(2026-12-28)から切り抜き |
| gun_smg.png / gun_sg.png / gun_dmr.png | 武器選択の画面のほかの銃 | `tools/genchars.py` の icons |
| crate.png | 木箱 | `tools/genmaptiles.py` |
| milcrate.png | 軍用箱 | `tools/genchars.py` の milcrate |
| loot_scrap.png / loot_ammo.png / loot_blueprint.png | 物資のアイコン(HUD・武器選択・リザルト) | `tools/genloot.py`。模型も材質もこのリポジトリのプログラムで作っていて、外から取ってきた素材は使っていない |
| loot_*_ground.png | 床に落ちている物資(影つき) | 同じ |

Google の規約に、生成した画像をアプリで配布することを禁じる記述は見つかっていない(2026-12-28 に検索で確認。規約の全文は未読)。アプリとして配布する前に、その時点の規約を読んで確かめる。
