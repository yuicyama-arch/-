# 効果音の素材

このフォルダの WAV は、下の録音素材を `tools/gensfx.py` で加工したもの。
素材はすべて CC0(商用利用・アプリでの配布・加工が自由、表記の義務なし)。

| 使った素材 | 作者 | 使い道 | 入手先 |
|---|---|---|---|
| The Free Firearm Sound Library(Prepared SFX Library.7z) | Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney | 銃声すべて | https://opengameart.org/content/the-free-firearm-sound-library |
| Goblins Sound Pack(goblins_0.zip) | artisticdude | 敵が倒れる時の声(仮) | https://opengameart.org/content/goblins-sound-pack |
| Win Jingle(winjingle.zip) | Fupi | 脱出成功の音楽 | https://opengameart.org/content/win-jingle |
| 37 hits/punches(independent_nu_ljudbank-hits_and_punches.7z) | Independent.nu | 命中音 | https://opengameart.org/content/37-hitspunches |
| Shotgun Reload Sound Effects(First Shell.mp3, Subsequent Shells.mp3) | zer0_sol | 散弾を込める音 | https://opengameart.org/content/shotgun-reload-sound-effects |
| Gun Reload Sounds(assaultriflereload1.wav, shotguncock.wav) | SpringySpringo | SG のポンプ音、リロードの音 | https://opengameart.org/content/gun-reload-sounds |
| Handgun Reload Sound Effect(reload.wav) | zer0_sol | DMR をためる時の遊底の音 | https://opengameart.org/content/handgun-reload-sound-effect |
| Punch(qubodupPunch.7z) | Iwan 'qubodup' Gabovitch | キル音の打撃 | https://opengameart.org/content/punch |
| 75 CC0 breaking / falling / hit sfx(sfx_breaking_and_falling.zip) | rubberduck | キル音の砕ける音、命中・着弾の音、物資を数える音 | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx |
| Metal Impact Sounds(clink1〜3.wav, bing1.wav) | BMacZero | キル音の金属音、脱出カウントの音 | https://opengameart.org/content/metal-impact-sounds |

## 作り直す時の素材の置き方

```
素材のフォルダ/
  Prepared SFX Library/   (Prepared SFX Library.7z を展開したもの)
  punch/                  (qubodupPunch.7z を展開したもの)
  bfh/                    (sfx_breaking_and_falling.zip を展開したもの)
  goblins/                (goblins_0.zip を展開したもの)
  winjingle/              (winjingle.zip を展開したもの)
  hits/                   (independent_nu_ljudbank-hits_and_punches.7z を展開したもの)
  ShotgunSounds/          (First Shell.mp3, Subsequent Shells.mp3)
  mech/                   (assaultriflereload1_0.wav, shotguncock_0.wav, reload.wav)
  metal/                  (clink1_0.wav, clink2.wav, clink3.wav, bing1.wav)
```

`python3 tools/gensfx.py 素材のフォルダ` で、このフォルダの WAV が書き直される。
