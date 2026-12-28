"""銃声とキル音の音源ファイル(src/assets/sfx/*.wav)を、録音素材から作る。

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


def punch(seconds, start, end, speed, decay):
    """低音の押し出し。スマホでも聞こえるよう、中音から下げる"""
    t = np.arange(int(seconds * RATE)) / RATE
    return np.sin(2 * np.pi * np.cumsum(end + (start - end) * np.exp(-t * speed)) / RATE) * np.exp(-t * decay)


def shelf(data, freq, gain):
    """freq より上の高音を gain 倍にする"""
    return data + band(data, low=freq) * (gain - 1)


def decaying(data, decay):
    """録音の質感だけを残し、消え方をなめらかにする。
    射撃場の壁からの反射が固まって返ってくると、二度撃ったように聞こえるため"""
    w = np.hanning(int(0.05 * RATE))
    level = np.sqrt(np.convolve(data**2, w / w.sum(), mode='same'))
    t = np.arange(len(data)) / RATE
    return data / np.maximum(level, 1e-4) * np.exp(-t * decay)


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


def save(name, data, fade=0.12):
    peak = np.abs(data).max()
    data = data * min(1, 0.95 / peak)
    n = int(fade * RATE)
    data[-n:] *= np.linspace(1, 0, n) ** 2
    # ゲーム側で直接読めるよう、余計な情報のない 16bit の WAV にする
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-fflags', '+bitexact',
           '-ar', '32000', '-c:a', 'pcm_s16le', str(OUT / f'{name}.wav')]
    subprocess.run(cmd, input=data.astype(np.float32).tobytes(), check=True)


def shot(name, seconds, near, far, *, thick, hold, tail, low, bright, loud, high=None):
    """近くの録音(破裂)に、離れた録音(響き)を重ねる。near と far は (ファイル, 秒, マイク)。
    hold は破裂が消えていく速さ、tail は響きの (大きさ, 消えていく速さ)、low は低音の (始まり, 終わり, 速さ, 消える速さ, 大きさ)"""
    for i, (file, at, ch) in enumerate(near):
        t = np.arange(int(seconds * RATE)) / RATE
        body = shelf(thicken(cut(load(file, ch), at, seconds), thick), 1800, bright) * np.exp(-np.clip(t - 0.012, 0, None) * hold)
        body /= np.abs(body).max()
        far_file, far_at, far_ch = far[i % len(far)]
        # 離れた録音の、破裂が過ぎた後の響きだけを使う
        room = cut(load(far_file, far_ch), far_at, seconds + 0.06)[-len(t) :]
        room = band(decaying(room, tail[1]), low=250) * np.clip(t / 0.015, 0, 1)
        burst, drive = crush(body, loud)
        # 低音は潰さずに足す。一緒に潰すと、電子音のような唸りになる
        mixed = np.tanh(burst + room * tail[0] + punch(seconds, *low[:4]) * low[4])
        mixed = band(mixed, high=high) if high else mixed
        mixed *= 0.95 / np.abs(mixed).max()
        print(f'{name}_{i:<3} 潰し具合 {drive:4.1f}  大きさ {phone_level(mixed):5.1f}dB')
        save(f'{name}_{i}', mixed)


def guns():
    lib = 'Prepared SFX Library'
    ar, ar_far = f'{lib}/AR-15/D_32P.wav', f'{lib}/AR-15/D_24P.wav'
    shot('shotAr', 0.5, [(ar, 0.70, 1), (ar, 5.65, 1), (ar, 0.70, 1), (ar, 5.65, 1)], [(ar_far, 0.55, 0), (ar_far, 3.91, 0), (ar_far, 3.91, 1), (ar_far, 0.55, 1)],
         thick=0.8, hold=13, tail=(0.85, 11), low=(420, 110, 26, 20, 0.95), bright=1.5, loud=-6.5)
    smg, smg_far = f'{lib}/PPSh/P_30P.wav', f'{lib}/Carl Gustav M45/G_20P.wav'
    shot('shotSmg', 0.3, [(smg, t, 0) for t in (0.97, 4.39, 8.24, 11.42)], [(smg_far, 0.34, 0), (smg_far, 2.25, 0)],
         thick=0.75, hold=22, tail=(0.7, 19), low=(560, 170, 40, 34, 0.8), bright=1.3, loud=-7)
    sg, sg_far = f'{lib}/Nova/O_21P.wav', f'{lib}/Nova/O_17P.wav'
    shot('shotSg', 0.9, [(sg, 0.43, 1), (sg, 3.46, 1), (sg, 0.43, 1), (sg, 3.46, 1)], [(sg_far, 0.69, 0), (sg_far, 3.71, 0), (sg_far, 3.71, 1), (sg_far, 0.69, 1)],
         thick=0.65, hold=11, tail=(0.55, 7.5), low=(260, 60, 26, 19, 0.7), bright=2.6, loud=-7)
    dmr, dmr_far = f'{lib}/Mosin Nagant/M_21P.wav', f'{lib}/Mosin Nagant/M_26P.wav'
    shot('shotDmr', 1.2, [(dmr, t, 1) for t in (1.03, 5.02, 9.15, 14.13)], [(dmr_far, 1.14, 0), (dmr_far, 6.10, 0)],
         thick=0.6, hold=15, tail=(0.5, 6), low=(320, 65, 32, 23, 0.55), bright=4, loud=-6.5)
    # 敵の銃は離れた録音を主役にし、高音を削って自分の銃声と区別する
    sks = f'{lib}/SKS/U_19P.wav'
    shot('shotEnemy', 0.45, [(sks, t, 0) for t in (2.61, 8.01, 12.79)], [(sks, 2.61, 1), (sks, 8.01, 1)],
         thick=0.35, hold=20, tail=(0.36, 12), low=(360, 130, 34, 32, 0.3), bright=1.8, loud=-11, high=2800)
    shot('shotSniper', 1.0, [(dmr_far, t, 1) for t in (1.14, 6.10, 10.74)], [(dmr_far, 1.14, 0), (dmr_far, 6.10, 0)],
         thick=0.5, hold=12, tail=(0.5, 6.5), low=(400, 75, 30, 22, 0.4), bright=2.6, loud=-6.5, high=6500)


def kill():
    """着弾の打撃 → 砕ける音 → 仕留めた合図の金属音 → 倒れる音"""
    n = int(0.55 * RATE)
    t = np.arange(n) / RATE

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
        u = np.clip(t - 0.042, 0, None)
        ding = sum(np.sin(2 * np.pi * f * u) * g * np.exp(-u * d) for f, g, d in ((1480, 0.5, 15), (2217, 0.34, 19), (3730, 0.2, 34), (5920, 0.12, 60)))
        clink = band(cut(load(f'metal/clink{i + 1}{"_0" if i == 0 else ""}.wav'), 0.05, 0.2), low=1200)
        mixed = (
            place(body, 0, 1.0)
            + place(crack, 0.004, 0.75)
            + punch(0.55, 520, 90, 30, 22)[:n] * 0.45
            + ding * np.clip(u * 1500, 0, 1) * 0.55
            + place(clink, 0.042, 0.3)
            + place(fall, 0.27 + rng.uniform(-0.015, 0.015), 0.3)
        )
        save(f'kill_{i}', crush(mixed, -9)[0], fade=0.05)


OUT.mkdir(parents=True, exist_ok=True)
guns()
kill()
