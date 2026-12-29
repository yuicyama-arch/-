"""銃声・キル音・敵の声などの音源ファイル(src/assets/sfx/*.wav)を、録音素材から作る。

使い方: python3 tools/gensfx.py <素材のフォルダ>   (numpy と ffmpeg が必要)
素材の入手先と、フォルダの置き方は src/assets/sfx/CREDITS.md を参照。
"""

import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 44100
OUT = Path(__file__).resolve().parent.parent / 'src/assets/sfx'
SRC = Path(sys.argv[1])
rng = np.random.default_rng(7)


def load(path, channel=0):
    """左右を混ぜると音が打ち消し合って痩せるので、片方のマイクだけを使う"""
    cmd = ['ffmpeg', '-v', 'error', '-i', str(SRC / path), '-af', f'pan=mono|c0=c{channel}', '-ar', str(RATE), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32).astype(np.float64)


def cut(data, near, seconds):
    """near 秒の付近で最初に跳ね上がる瞬間から切り出し、大きさをそろえる"""
    start = max(0, int((near - 0.05) * RATE))
    window = np.abs(data[start : start + int(0.12 * RATE)])
    onset = start + int(np.argmax(window > window.max() * 0.12))
    start = max(0, onset - 12)
    length = int(seconds * RATE)
    seg = data[start : start + length]
    seg = np.pad(seg, (0, length - len(seg)))
    return seg / np.abs(seg).max()


def band(data, low=None, high=None):
    """なだらかな帯域フィルタ"""
    f = np.fft.rfftfreq(len(data) * 2, 1 / RATE)
    g = np.ones_like(f)
    if low:
        g *= (f / low) ** 2 / (1 + (f / low) ** 2)
    if high:
        g /= np.sqrt(1 + (f / high) ** 4)
    return np.fft.irfft(np.fft.rfft(data, len(data) * 2) * g)[: len(data)]


def thicken(data, amount):
    """大きな所を抑えて、続く小さな音を持ち上げる。乾いた録音に厚みを出す"""
    env = np.empty_like(data)
    level = 0.0
    release = np.exp(-1 / (0.035 * RATE))
    for i, v in enumerate(np.abs(data)):
        level = max(v, level * release)
        env[i] = level
    out = data * (np.maximum(env, 0.02) ** -amount)
    return out / np.abs(out).max()


def shelf(data, freq, gain):
    """freq より上の高音を gain 倍にする"""
    return data + band(data, low=freq) * (gain - 1)


def phone_level(data):
    """スマホのスピーカーで聞こえる、鳴り始め 50ms の大きさ(dB)"""
    head = band(data, low=300)[: int(0.05 * RATE)]
    return 20 * np.log10(np.sqrt((head**2).mean()) + 1e-9)


def crush(data, loud):
    """鳴り始めの大きさが loud(dB)になるまで音を潰す。上限を決め、潰しすぎて音が濁るのを防ぐ"""
    drives = np.geomspace(0.8, 8, 40)
    for drive in drives:
        out = np.tanh(band(data, low=60) * drive)
        out *= 0.95 / np.abs(out).max()
        if phone_level(out) >= loud:
            break
    return out, drive


def repitch(data, rate):
    """録音を rate 倍の速さで再生する。1 より小さいと、低く大きな銃や太い声になる"""
    return np.interp(np.arange(0, len(data) - 1, rate), np.arange(len(data)), data)


def fit(data, seconds):
    n = int(seconds * RATE)
    return np.pad(data[:n], (0, max(0, n - len(data))))


def soften(data, amount):
    """響きの山と谷の差を amount(0〜1)だけ縮める。射撃場の壁からの強い反射が、二度撃ちに聞こえるのを防ぐ"""
    w = np.hanning(int(0.06 * RATE))
    level = np.sqrt(np.convolve(data**2, w / w.sum(), mode='same'))
    t = np.arange(len(data)) / RATE
    # 録音そのものの減り方を基準にして、そこからはみ出た分だけを抑える
    use = level > level.max() * 1e-3
    slope, base = np.polyfit(t[use], np.log(level[use]), 1)
    return data * (np.exp(base + slope * t) / np.maximum(level, 1e-5)) ** amount


def limit(data, over):
    """突き出た山だけを over(dB)ぶん抑える。録音の質感を壊さずに音量をかせぐ"""
    ceiling = np.abs(data).max() * 10 ** (-over / 20)
    x = data / ceiling
    knee = 0.6
    big = np.abs(x) > knee
    x[big] = np.sign(x[big]) * (knee + (1 - knee) * np.tanh((np.abs(x[big]) - knee) / (1 - knee)))
    return x


def save(name, data, fade=0.12):
    data = band(data, low=55)
    data = data * 0.95 / np.abs(data).max()
    n = int(fade * RATE)
    data[-n:] *= np.linspace(1, 0, n) ** 2
    # ゲーム側で直接読めるよう、余計な情報のない 16bit の WAV にする
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-fflags', '+bitexact',
           '-ar', '32000', '-c:a', 'pcm_s16le', str(OUT / f'{name}.wav')]
    subprocess.run(cmd, input=data.astype(np.float32).tobytes(), check=True)


LIB = 'Prepared SFX Library'


def layer(files, gain, *, rate=1.0, low=None, high=None, at=0.0, skip=0.0, even=0.0, length=None):
    """銃声に重ねる録音。files は (ファイル, 発砲の秒, マイク) の一覧で、1発ごとに順に使う。
    rate は再生の速さ、at は鳴らし始める秒、even は響きのならし具合。
    skip は頭を飛ばす秒。離れた録音の、最初の反射が届く所から使うと、響きが発砲の直後につながる"""
    return dict(files=files, gain=gain, rate=rate, low=low, high=high, at=at, skip=skip, even=even, length=length)


def gun(name, seconds, takes, over, *layers, weight=None):
    """実際の録音だけを重ねて、1つの銃声にする。電子音は足さない。
    weight は (境目のHz, 倍率)。境目より上の高音を抑え、重心を下げる"""
    for i in range(takes):
        mixed = np.zeros(int(seconds * RATE))
        for spec in layers:
            file, at, ch = spec['files'][i % len(spec['files'])]
            span = spec['length'] or seconds
            seg = repitch(cut(load(file, ch), at, (span + spec['skip']) * spec['rate'] + 0.01), spec['rate'])
            if spec['even']:
                seg = soften(seg, spec['even'])
            seg = seg[int(spec['skip'] * RATE) :]
            if spec['skip']:
                seg = seg * np.clip(np.arange(len(seg)) / (0.012 * RATE), 0, 1)
            if spec['low'] or spec['high']:
                seg = band(seg, low=spec['low'], high=spec['high'])
            seg = fit(seg, span) * np.minimum(1, np.linspace(6, 0, int(span * RATE)))
            start = int(spec['at'] * RATE)
            n = min(len(seg), len(mixed) - start)
            mixed[start : start + n] += seg[:n] * spec['gain']
        if weight:
            mixed = shelf(mixed, *weight)
        out = limit(mixed, over)
        print(f'{name}_{i}  大きさ {phone_level(out * 0.95 / np.abs(out).max()):5.1f}dB')
        save(f'{name}_{i}', out)


def guns():
    # 重ねるのは近くで録った2丁と、離れて録った響きだけ。何枚も重ねたり、同じ音をずらして足したりすると機械の音に聞こえる
    ar15 = [(f'{LIB}/AR-15/D_32P.wav', t, 1) for t in (0.70, 5.65)]
    ak = [(f'{LIB}/AK-47/C_28P.wav', t, 0) for t in (0.61, 3.25, 6.02, 9.15)]
    # ライノ: AR-15 に、低く落とした AK-47 の太さを足す
    gun('shotAr', 0.6, 4, 9,
        layer(ar15, 1.0, rate=0.92),
        layer(ak, 1.2, rate=0.66, high=3000),
        layer([(f'{LIB}/AK-47/C_31P.wav', 0.33, 0), (f'{LIB}/AK-47/C_31P.wav', 4.41, 1)], 1.1, rate=0.9, skip=0.11, even=0.45, at=0.006),
        weight=(2600, 0.8))
    # ホーネット: 短機関銃に、少し低くした拳銃の芯を足す。軽く速い音にする
    gun('shotSmg', 0.34, 4, 9,
        layer([(f'{LIB}/PPSh/P_30P.wav', t, 0) for t in (0.98, 4.40, 8.26, 11.44)], 1.0, rate=1.02),
        layer([(f'{LIB}/Walther PPQ/X_39P.wav', t, 0) for t in (1.40, 6.44, 10.66)], 0.7, rate=0.85, high=5000),
        layer([(f'{LIB}/Carl Gustav M45/G_20P.wav', 0.34, 0), (f'{LIB}/Carl Gustav M45/G_20P.wav', 2.25, 0)], 1.1, rate=0.9, skip=0.19, even=0.5, at=0.005))
    # ブルドッグ: 12ゲージ2丁。片方を低く落とす。最後にポンプを引く
    gun('shotSg', 1.0, 4, 10,
        layer([(f'{LIB}/Nova/O_21P.wav', 0.43, 1), (f'{LIB}/Nova/O_21P.wav', 3.46, 1)], 1.0, rate=0.9),
        layer([(f'{LIB}/Mossberg/N_30P.wav', 1.69, 0), (f'{LIB}/Mossberg/N_30P.wav', 4.96, 0)], 1.5, rate=0.5, high=2000),
        layer([(f'{LIB}/Model 12/K_17P.wav', 0.90, 0), (f'{LIB}/Model 12/K_17P.wav', 7.05, 1)], 1.6, rate=0.78, skip=0.13, even=0.45, at=0.008),
        layer([('mech/shotguncock_0.wav', 0.06, 0)], 0.12, rate=0.92, low=200, at=0.42, length=0.36),
        weight=(2400, 0.75))
    far = f'{LIB}/Mosin Nagant/M_26P.wav'
    # ヘロン: 重い一撃の後に、遠ざかる長い響き
    gun('shotDmr', 1.4, 4, 9,
        layer([(f'{LIB}/Mosin Nagant/M_21P.wav', t, 1) for t in (1.03, 5.02, 9.15, 14.13)], 1.0, rate=0.92),
        layer([(f'{LIB}/Tikka/W_29P.wav', 0.57, 1), (f'{LIB}/Tikka/W_29P.wav', 5.66, 1)], 1.2, rate=0.68, high=3200),
        layer([(far, 1.14, 0), (far, 6.10, 0), (far, 10.74, 0)], 1.6, rate=0.88, skip=0.14, even=0.3, at=0.008),
        weight=(2600, 0.8))
    # 敵の銃は離れた録音だけを使い、高音を削って、自分の銃声と区別する
    sks = f'{LIB}/SKS/U_19P.wav'
    gun('shotEnemy', 0.5, 3, 9,
        layer([(sks, t, 0) for t in (2.61, 8.01, 12.79)], 1.0, high=3200, length=0.09),
        layer([(sks, t, 0) for t in (8.01, 12.79, 2.61)], 0.9, skip=0.13, even=0.6, at=0.008, high=2600))
    arisaka = f'{LIB}/Arisaka/E_18P.wav'
    gun('shotSniper', 1.1, 3, 11,
        layer([(far, t, 1) for t in (1.14, 6.10, 10.74)], 1.0, high=7000, length=0.1),
        layer([(arisaka, 4.48, 0)], 0.8, rate=0.8, high=2500, length=0.1),
        layer([(far, t, 1) for t in (6.10, 10.74, 1.14)], 1.4, skip=0.12, even=0.4, at=0.008, high=5000))


def clip(name, picks, *, fade=0.03, over=0):
    """録音の一部をそのまま使う。picks は (録音, 始まりの秒, 長さ, 再生の速さ) の一覧。
    over は山を抑える量(dB)で、短い音どうしの大きさをそろえる時に使う"""
    for i, (file, at, seconds, rate) in enumerate(picks):
        data = load(file)
        seg = repitch(data[int(at * RATE) : int((at + seconds) * RATE)], rate)
        head = int(0.002 * RATE)
        seg[:head] *= np.linspace(0, 1, head)
        save(f'{name}_{i}', limit(seg, over) if over else seg, fade=fade)


def stack(name, seconds, over, *parts):
    """短い録音を、時間をずらして並べる。parts は (録音, 始まりの秒, 長さ, 再生の速さ, 鳴らす秒, 大きさ, 下限のHz, 上限のHz)"""
    mixed = np.zeros(int(seconds * RATE))
    for file, at, length, rate, start, gain, low, high in parts:
        seg = repitch(load(file)[int(at * RATE) : int((at + length) * RATE)], rate)
        seg = band(seg / np.abs(seg).max(), low=low, high=high) * np.minimum(1, np.linspace(5, 0, len(seg)))
        i = int(start * RATE)
        n = min(len(seg), len(mixed) - i)
        mixed[i : i + n] += seg[:n] * gain
    save(name, limit(mixed, over), fade=0.05)


def strike(name, seconds, over, *parts):
    """弾が当たる音。録音の当たる瞬間を探して頭をそろえ、重ねる。
    parts は (録音, 当たる付近の秒, 再生の速さ, 鳴らす秒, 大きさ, 下限のHz, 上限のHz)"""
    mixed = np.zeros(int(seconds * RATE))
    for file, near, rate, start, gain, low, high in parts:
        seg = band(repitch(cut(load(file), near, seconds * rate + 0.01), rate), low=low, high=high)
        i = int(start * RATE)
        n = min(len(seg), len(mixed) - i)
        mixed[i : i + n] += seg[:n] / np.abs(seg).max() * gain
    save(name, limit(mixed, over), fade=seconds * 0.5)


def voices():
    """敵が倒れる時の声。人が演じた短い声を、ほぼそのまま使う"""
    # ラッシャーは鬼なので、低くうなりながら沈んでいく巨人の声。ほかはゴブリンの声で、マークスマンは少し高くする
    picks = {
        'gruntDie': (['goblins/goblin-5', 'goblins/goblin-11', 'goblins/goblin-8'], 1.0),
        'rusherDie': (['rpgpack/giant2', 'rpgpack/giant5', 'rpgpack/giant1'], 0.9),
        'marksmanDie': (['goblins/goblin-2', 'goblins/goblin-13'], 1.12),
    }
    for name, (files, rate) in picks.items():
        for i, file in enumerate(files):
            data = load(f'{file}.wav')
            loud = np.where(np.abs(data) > np.abs(data).max() * 0.04)[0]
            seg = repitch(data[max(0, loud[0] - 200) : loud[-1] + 2000], rate)
            save(f'{name}_{i}', band(seg, low=150), fade=0.05)
            print(f'{name}_{i}  {len(seg) / RATE:.2f}秒')


def handling():
    """銃声と一緒に鳴る音(命中・着弾・操作)と、脱出が決まるまでの音"""
    # 敵に当たった音: 体を打つ鋭い「バシッ」に、装甲に当たる短い金属音を足す
    for i, slap in enumerate(('10', '13', '29', '37')):
        strike(f'hit_{i}', 0.14, 10,
            (f'towel/wet_towel_on_body-{slap}.flac', 0.05, 1.0, 0.0, 1.0, 180, None),
            (f'bfh/bfh1_metal_hit_0{6 if i % 2 else 4}.ogg', 0.02, 1.0, 0.003, 0.4, 900, 9000))
    # 自分が撃たれた音: 敵より低く長い「ドスッ」に、防弾板が受ける音と、装備の揺れる音を足す
    for i, (slap, plate) in enumerate((('34', 5), ('06', 7), ('26', 3))):
        strike(f'hurt_{i}', 0.32, 6,
            (f'towel/wet_towel_on_body-{slap}.flac', 0.02, 0.8, 0.0, 1.0, 120, None),
            (f'card/impact.{plate}.ogg', {5: 0.65, 7: 0.29, 3: 0.37}[plate], 0.7, 0.0, 0.7, 120, 4000),
            ('bfh/bfh1_metal_hit_04.ogg', 0.02, 0.8, 0.02, 0.3, 700, 7000))
    clip('wall', [('bfh/bfh1_rock_hit_01.ogg', 0.0, 0.06, 1.0), ('bfh/bfh1_hit_04.ogg', 0.08, 0.08, 1.0), ('bfh/bfh1_hit_09.ogg', 0.03, 0.06, 0.9)], fade=0.015)
    rifle, body, thud = 'reload/ec3.wav', 'bfh/bfh1_metal_hit_05.ogg', 'metal/thud2.wav'
    # 弾倉を抜く「カチャ」
    stack('reloadStart_0', 0.36, 5,
        (rifle, 0.2, 0.2, 0.8, 0.0, 0.8, None, None),
        (rifle, 0.41, 0.12, 0.8, 0.14, 0.7, None, None),
        (body, 0.0, 0.2, 0.9, 0.14, 0.4, None, 2500))
    # 弾倉を叩き込む「ガッ」と、遊底が閉じる「チャッ」
    for i, bolt in enumerate((3.725, 3.265)):
        stack(f'reloadEnd_{i}', 0.55, 8,
            ('reload/clipload1.wav', 0.065, 0.19, 0.78, 0.0, 1.0, None, None),
            (thud, 0.03, 0.25, 0.85, 0.0, 0.9, 120, 3000),
            (rifle, bolt, 0.24, 0.8, 0.17, 1.0, None, None),
            (body, 0.0, 0.2, 0.75, 0.255, 0.9, 120, 4000))
    # 弾倉が空の時に引き金を引いた「カチッ」。撃鉄の音に、小さなばねの音を続ける
    for i, (hammer, rate) in enumerate(((0.417, 1.0), (0.207, 0.85))):
        stack(f'dryFire_{i}', 0.12, 6,
            (rifle, hammer, 0.07, rate, 0.0, 1.0, None, None),
            (rifle, 0.881, 0.05, 0.9, 0.035, 0.35, None, None))
    # 箱: 留め金が外れる「ガチャ」と、重いふたが開く「ゴトッ」
    for i, (lid, gain) in enumerate((('wood_misc_04', 1.0), ('wood_slam_02', 0.65))):
        stack(f'crateOpen_{i}', 0.55, 4,
            ('woodmetal/metal_hit_01.ogg', 0.02, 0.09, 0.9, 0.0, 0.8, None, 7000),
            ('woodmetal/metal_open_01.ogg', 0.05, 0.08, 0.9, 0.07, 0.55, None, 7000),
            (f'woodmetal/{lid}.ogg', 0.0, 0.32, 0.8, 0.18, gain, None, None))
    # 物資: 金属の部品をつかみ取る「チャッ」。続けて鳴るので短くし、3通りを鳴らし分ける
    for i, (part, at) in enumerate((('keys_02', 0.0), ('keys_03', 0.05), ('misc_14', 0.0))):
        stack(f'pickup_{i}', 0.2, 6, (f'woodmetal/{part}.ogg', at, 0.2, 1.0, 0.0, 1.0, 300, 7000))
    clip('shell', [('ShotgunSounds/First Shell.mp3', 0.44, 0.2, 0.95), ('ShotgunSounds/Subsequent Shells.mp3', 1.1, 0.17, 0.95)])
    clip('charge', [('mech/reload.wav', 1.03, 0.26, 0.8)])
    clip('extractTick', [('metal/bing1.wav', 0.03, 0.4, 1.0)], fade=0.2)
    clip('count', [('bfh/bfh1_metal_hit_06.ogg', 0.0, 0.1, 1.0)])
    # カウントの 0 ちょうどで聞こえるよう、出だしから大きく鳴らす。シンバルの盛り上がりから一撃が来て、最後にもう一度決まる所まで
    clip('extracted', [('epic/prod.wav', 5.6, 5.1, 1.0)], fade=1.4, over=2.5)


def kill():
    """着弾の打撃 → 砕ける音 → 仕留めた合図の金属音 → 倒れる音。どれも録音だけで作る"""
    n = int(0.55 * RATE)

    def place(seg, at, gain):
        out = np.zeros(n)
        i = int(at * RATE)
        m = min(n - i, len(seg))
        out[i : i + m] = seg[:m] * gain * np.linspace(1, 0, m) ** 1.5
        return out

    cracks = ('wood_breaking_01', 0.051), ('wood_breaking_02', 0.033), ('wood_breaking_04', 0.047)
    for i, hit in enumerate(('01', '04', '05')):
        body = thicken(cut(load(f'punch/qubodupPunch/qubodupPunch{hit}.flac'), 0.05, 0.4), 0.35)
        crack = band(cut(load(f'bfh/bfh1_{cracks[i][0]}.ogg'), cracks[i][1], 0.18), low=900, high=6000)
        fall = band(cut(load('punch/qubodupPunch/qubodupPunch02.flac'), 0.05, 0.25), low=150, high=1200)
        # 合図はヒットストップ(約40ms)が明ける瞬間に鳴らす
        clink = band(cut(load(f'metal/clink{i + 1}{"_0" if i == 0 else ""}.wav'), 0.05, 0.25), low=900)
        mixed = (
            place(body, 0, 1.0)
            + place(crack, 0.004, 0.75)
            + place(clink, 0.042, 0.7)
            + place(fall, 0.27 + rng.uniform(-0.015, 0.015), 0.3)
        )
        save(f'kill_{i}', crush(mixed, -9)[0], fade=0.05)


OUT.mkdir(parents=True, exist_ok=True)
guns()
kill()
kill()
voices()
handling()
