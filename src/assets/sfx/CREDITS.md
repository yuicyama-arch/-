# 効果音の素材

このフォルダの MP3 は、下の録音素材を `tools/gensfx.py` で加工したもの。
素材はすべて CC0(商用利用・アプリでの配布・加工が自由、表記の義務なし)。

| 使った素材 | 作者 | 使い道 | 入手先 |
|---|---|---|---|
| The Free Firearm Sound Library(Prepared SFX Library.7z) | Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney | 銃声すべて | https://opengameart.org/content/the-free-firearm-sound-library |
| Punch(qubodupPunch.7z) | Iwan 'qubodup' Gabovitch | キル音の打撃 | https://opengameart.org/content/punch |
| 75 CC0 breaking / falling / hit sfx(sfx_breaking_and_falling.zip) | rubberduck | キル音の砕ける音 | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx |
| Metal Impact Sounds(clink1〜3.wav) | BMacZero | キル音の金属音 | https://opengameart.org/content/metal-impact-sounds |

## 作り直す時の素材の置き方

```
素材のフォルダ/
  Prepared SFX Library/   (1つ目の .7z を展開したもの)
  punch/                  (2つ目の .7z を展開したもの)
  bfh/                    (3つ目の .zip を展開したもの)
  metal/                  (clink1_0.wav, clink2.wav, clink3.wav)
```

`python3 tools/gensfx.py 素材のフォルダ` で、このフォルダの MP3 が書き直される。
