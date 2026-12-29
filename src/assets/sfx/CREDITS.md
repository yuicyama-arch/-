# 効果音の素材

このフォルダの WAV は、下の録音素材を `tools/gensfx.py` で加工したもの。
素材はすべて CC0(商用利用・アプリでの配布・加工が自由、表記の義務なし)。

| 使った素材 | 作者 | 使い道 | 入手先 |
|---|---|---|---|
| The Free Firearm Sound Library(Prepared SFX Library.7z) | Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney | 銃声すべて | https://opengameart.org/content/the-free-firearm-sound-library |
| Goblins Sound Pack(goblins_0.zip) | artisticdude | グラントとマークスマンが倒れる時の声(仮) | https://opengameart.org/content/goblins-sound-pack |
| RPG Sound Pack(rpg_sound_pack.zip の giant1, 2, 5.wav) | artisticdude | ラッシャー(鬼)が倒れる時の声(仮) | https://opengameart.org/content/rpg-sound-pack |
| 100 CC0 metal and wood SFX(100-CC0-wood-metal-SFX.zip) | rubberduck | 箱を開ける音、物資を拾う音 | https://opengameart.org/content/100-cc0-metal-and-wood-sfx |
| Production Theme Intro (epic orchestra)(Production_Intro_Theme.wav) | nene | 脱出成功の音楽 | https://opengameart.org/content/production-theme-intro-epic-orchestra |
| Equipment Clicks III(equipment_clicks3.wav) | LFA | リロードの遊底の音、弾切れの音 | https://opengameart.org/content/equipment-clicks-iii |
| Gun Reload Sound Effects(clipload1.wav) | BMacZero | リロードの弾倉の音 | https://opengameart.org/content/gun-reload-sound-effects |
| 40 wet towel club/pound/hit/attack sounds(wet_towel_on_body.7z) | Iwan 'qubodup' Gabovitch | 敵への命中音、自分が撃たれた音 | https://opengameart.org/content/40-wet-towel-clubpoundhitattack-sounds |
| 10 Impact/Shield Blocks(impact_-_starninjas.zip) | StarNinjas | 自分が撃たれた音 | https://opengameart.org/content/10-impactshield-blocks |
| Shotgun Reload Sound Effects(First Shell.mp3, Subsequent Shells.mp3) | zer0_sol | 散弾を込める音 | https://opengameart.org/content/shotgun-reload-sound-effects |
| Gun Reload Sounds(shotguncock.wav) | SpringySpringo | SG のポンプ音 | https://opengameart.org/content/gun-reload-sounds |
| Handgun Reload Sound Effect(reload.wav) | zer0_sol | DMR をためる時の遊底の音 | https://opengameart.org/content/handgun-reload-sound-effect |
| Punch(qubodupPunch.7z) | Iwan 'qubodup' Gabovitch | キル音の打撃 | https://opengameart.org/content/punch |
| 75 CC0 breaking / falling / hit sfx(sfx_breaking_and_falling.zip) | rubberduck | キル音の砕ける音、命中・被弾・着弾の音、リロードの金属音、物資を数える音 | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx |
| Metal Impact Sounds(clink1〜3.wav, bing1.wav, thud2.wav) | BMacZero | キル音の金属音、脱出カウントの音、リロードの打撃音 | https://opengameart.org/content/metal-impact-sounds |

## 作り直す時の素材の置き方

```
素材のフォルダ/
  Prepared SFX Library/   (Prepared SFX Library.7z を展開したもの)
  punch/                  (qubodupPunch.7z を展開したもの)
  bfh/                    (sfx_breaking_and_falling.zip を展開したもの)
  goblins/                (goblins_0.zip を展開したもの)
  rpgpack/                (rpg_sound_pack.zip の NPC/giant の中身を置く)
  woodmetal/              (100-CC0-wood-metal-SFX.zip を展開したもの)
  epic/                   (Production_Intro_Theme.wav を prod.wav という名前で置く)
  reload/                 (clipload1.wav と、equipment_clicks3.wav を ec3.wav という名前で置く)
  towel/                  (wet_towel_on_body.7z の flac を置く)
  card/                   (impact_-_starninjas.zip の中身を置く)
  ShotgunSounds/          (First Shell.mp3, Subsequent Shells.mp3)
  mech/                   (shotguncock_0.wav, reload.wav)
  metal/                  (clink1_0.wav, clink2.wav, clink3.wav, bing1.wav, thud2.wav)
```

`python3 tools/gensfx.py 素材のフォルダ` で、このフォルダの WAV が書き直される。
