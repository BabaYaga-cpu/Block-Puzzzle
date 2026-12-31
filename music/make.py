"""Writes GridShift's background music. Every sound is computed here: no samples,
loops or recordings from anyone else, so there is no licence to follow.

Usage: python3 music/make.py [track ...]      (needs numpy and ffmpeg)
Each track is 32 bars with a soft start and end, saved as music/<track>.mp3.
"""
import subprocess, sys, wave
from pathlib import Path
import numpy as np

SR = 32000
HERE = Path(__file__).parent
hz = lambda m: 440 * 2 ** ((m - 69) / 12)

# name: tempo, four chords (bass first), scale for the melody, and what plays
TRACKS = {
    "rainy-window": dict(bpm=74, swing=.17, seed=11, lead="bell", drums="full", rain=.030, crackle=.7, scale=[62, 65, 67, 69, 72, 74, 77],
        chords=[[38, 60, 64, 65, 69], [43, 59, 64, 65, 69], [36, 59, 62, 64, 67], [45, 60, 64, 67, 71]]),
    "night-bus": dict(bpm=82, swing=.20, seed=24, lead="keys", drums="full", rain=0, crackle=1, scale=[65, 68, 70, 72, 75, 77, 80],
        chords=[[41, 60, 63, 67, 68], [37, 60, 63, 65, 68], [44, 60, 63, 67, 70], [39, 58, 61, 65, 68]]),
    "slow-sunday": dict(bpm=70, swing=.12, seed=37, lead="pluck", drums="brush", rain=0, crackle=.5, scale=[67, 69, 71, 74, 76, 79, 81],
        chords=[[43, 59, 62, 66, 69], [40, 59, 62, 66, 67], [36, 59, 62, 64, 67], [38, 57, 60, 64, 67]]),
    "stargazing": dict(bpm=62, swing=0, seed=52, lead="box", drums="none", rain=.012, crackle=.25, scale=[71, 73, 76, 78, 80, 83, 85],
        chords=[[40, 59, 63, 66, 68], [37, 59, 63, 64, 68], [45, 59, 61, 64, 68], [42, 57, 61, 64, 71]]),
}


def env(n, attack, decay):
    t = np.arange(n) / SR
    return np.minimum(1, t / attack) * np.exp(-t / decay)


def release(x, seconds):
    n = min(len(x), int(seconds * SR))
    x[-n:] *= np.linspace(1, 0, n) ** 2
    return x


def keys(m, sec, vel=1):
    """An electric piano: a soft tone with a short bell at the front."""
    n = int(sec * SR); t = np.arange(n) / SR; f = hz(m)
    tine = np.sin(2 * np.pi * f * 7 * t) * np.exp(-t / .07) * .25 * vel
    body = np.sin(2 * np.pi * f * t + (1.1 * vel * np.exp(-t / .5) + .12) * np.sin(2 * np.pi * f * t) + tine)
    return release(body * env(n, .006, 1.6 * (60 / m) ** 2) * vel, .15)


def bell(m, sec, vel=1):
    n = int(sec * SR); t = np.arange(n) / SR; f = hz(m)
    x = np.sin(2 * np.pi * f * t) + .22 * np.sin(2 * np.pi * f * 3.99 * t) * np.exp(-t / .12)
    return release(x * (1 + .12 * np.sin(2 * np.pi * 5 * t)) * env(n, .004, .8) * vel, .1)


def box(m, sec, vel=1):
    n = int(sec * SR); t = np.arange(n) / SR; f = hz(m)
    x = np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t / .15) + .1 * np.sin(2 * np.pi * 5.4 * f * t) * np.exp(-t / .05)
    return release(x * env(n, .003, 1.1) * vel, .2)


def pluck(m, sec, vel=1):
    """A nylon string: a burst of noise going round a loop that dulls it (Karplus-Strong)."""
    n = int(sec * SR); p = SR / hz(m); size = int(p)
    noise = np.random.default_rng(m).uniform(-1, 1, size)
    for _ in range(3): noise = (noise + np.roll(noise, 1)) / 2
    out = np.empty(n + size); buf = noise; at = 0
    while at < n:
        out[at:at + size] = buf; at += size
        buf = .996 * (.5 * buf + .5 * np.roll(buf, 1))
    x = np.interp(np.arange(n) * size / p, np.arange(len(out)), out)     # in tune
    return release(x * env(n, .002, 1.4) * vel * 1.8, .1)


def pad(m, sec):
    n = int(sec * SR); t = np.arange(n) / SR; f = hz(m); x = 0
    for cents in (-6, 0, 7):
        g = f * 2 ** (cents / 1200)
        x = x + sum(np.sin(2 * np.pi * g * k * t + k + cents) / k ** 2.2 for k in (1, 2, 3))
    edge = min(1.4, sec / 2.2); return x * np.minimum(1, np.minimum(t, sec - t) / edge) ** 1.5 / 3


def sub(m, sec, vel=1):
    n = int(sec * SR); t = np.arange(n) / SR; f = hz(m)
    return release(np.tanh(1.3 * np.sin(2 * np.pi * f * t) + .15 * np.sin(4 * np.pi * f * t)) * env(n, .012, 1.4) * vel, .08)


def curve(x, gain):
    """Shape the sound by frequency: gain(f) for every f in Hz."""
    return np.fft.irfft(np.fft.rfft(x) * gain(np.fft.rfftfreq(len(x), 1 / SR)), len(x))


low = lambda hz_, order=2: lambda f: 1 / np.sqrt(1 + (f / hz_) ** (2 * order))
high = lambda hz_, order=2: lambda f: 1 - 1 / np.sqrt(1 + (f / hz_) ** (2 * order))


def make(name):
    T = TRACKS[name]; rng = np.random.default_rng(T["seed"]); beat = 60 / T["bpm"]; bars = 32
    total = int((bars * 4 * beat + 3.5) * SR)
    music, drums, wet = np.zeros((2, total)), np.zeros((2, total)), np.zeros((2, total))

    def put(bus, x, when, gain=1, pan=0, send=0):
        at = int(when * SR); x = x[:max(0, total - at)] * gain
        for ch, g in enumerate((np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4))):
            bus[ch, at:at + len(x)] += x * g
            if send: wet[ch, at:at + len(x)] += x * g * send

    def when(bar, b):                       # swung eighths, and nobody is exactly on time
        late = T["swing"] * beat if (b * 2) % 2 == 1 else 0
        return max(0, (bar * 4 + b) * beat + late + rng.normal(0, .006))

    # --- chords and bass ---------------------------------------------------
    calm = T["drums"] == "none"
    for bar in range(bars):
        root, *notes = T["chords"][bar % 4]
        part = bar // 8
        if calm:
            for i, m in enumerate(notes): put(music, pad(m, 4.6 * beat), max(0, bar * 4 * beat - .2 * beat), .10, (i - 1.5) * .4, .7)
            put(music, sub(root, 3.6 * beat), when(bar, 0), .20)
        else:
            hits = [(0, 2.4, .8), (2.5, 1.4, .55)] if bar % 2 == 0 else [(0, 1.4, .75), (1.5, 2.3, .6)]
            for b, length, vel in hits:
                start = when(bar, b)
                for i, m in enumerate(notes):
                    if T["lead"] == "pluck" and part % 2: continue      # the guitar takes over
                    put(music, keys(m, length * beat, vel), start + i * .013, .13, (i - 1.5) * .25, .3)
            if part or bar >= 4 or T["lead"] == "pluck":
                for b, length, m in [(0, 1.7, root), (2.5, 1.2, root if bar % 4 < 3 else root + 7)]:
                    put(music, sub(m, length * beat), when(bar, b), .30)
        if T["lead"] == "pluck":                                        # broken chords on the guitar
            for k, i in enumerate([0, 2, 1, 3, 2, 1, 3, 2]):
                put(music, pluck(notes[i] + (12 if k == 3 else 0), 1.6 * beat, .7 + .3 * (k % 4 == 0)), when(bar, k / 2), .15, .3, .35)

    # --- melody: a two-bar idea, answered, then varied ---------------------
    lead = dict(bell=bell, keys=keys, pluck=pluck, box=box)[T["lead"]]
    scale = T["scale"]

    def idea():
        at, spot, out = int(rng.integers(0, 2)) * .5, int(rng.integers(2, 5)), []
        while at < 6.5:
            length = float(rng.choice([.5, 1, 1.5, 2], p=[.36, .34, .18, .12]))
            if rng.random() < .8: out.append((at, spot, length))
            spot = int(np.clip(spot + rng.choice([-2, -1, -1, 1, 1, 2]), 0, len(scale) - 1)); at += length
        return out

    first, second = idea(), idea()
    for bar in range(4 if not calm else 2, bars - 2, 2):
        phrase = (bar // 2) % 4
        if (bar // 8) == 2 and phrase % 2: continue                     # room to breathe
        for at, spot, length in (first if phrase in (0, 2) else second):
            if phrase == 2 and rng.random() < .25: spot = min(spot + 1, len(scale) - 1)
            # lean on a chord tone on strong beats
            m = scale[spot]
            tones = {n % 12 for n in T["chords"][(bar + int(at // 4)) % 4]}
            if at % 2 == 0 and m % 12 not in tones:
                m = min((s for s in range(m - 4, m + 5) if s % 12 in tones), key=lambda s: abs(s - m))
            put(music, lead(m, max(1.2, length * 1.5) * beat, .6 + .3 * rng.random()), when(bar + int(at // 4), at % 4), .13 if calm else .11, -.25, .6)

    # --- drums ---------------------------------------------------------------
    if not calm:
        n = int(.3 * SR); t = np.arange(n) / SR
        kick = np.sin(2 * np.pi * (46 * t + 22 * .03 * (1 - np.exp(-t / .03)) * 2)) * env(n, .002, .11)
        noise = rng.normal(0, 1, n)
        snare = curve(noise, lambda f: low(4200)(f) * high(500)(f)) * env(n, .002, .07) + .35 * np.sin(2 * np.pi * 185 * t) * env(n, .001, .05)
        brush = curve(noise, lambda f: low(5200)(f) * high(1100)(f)) * env(n, .035, .09)
        hat = curve(rng.normal(0, 1, n), high(6500, 3)) * env(n, .001, .022)
        duck = np.ones(total)
        for bar in range(2, bars - 1):
            soft = T["drums"] == "brush"
            for b in ([0, 2.5] if bar % 2 == 0 else [0, 1.5, 2.5]):
                w = when(bar, b); put(drums, kick, w, .30 if soft else .46)
                a = int(w * SR); m = min(int(.22 * SR), total - a)
                duck[a:a + m] = np.minimum(duck[a:a + m], 1 - (.10 if soft else .24) * np.exp(-np.arange(m) / (.08 * SR)))
            for b in (1, 3): put(drums, brush if soft else snare, when(bar, b) + .012, .15 if soft else .17, .08, .12)
            for k in range(8):
                if rng.random() < .92: put(drums, hat, when(bar, k / 2), (.07 if k % 2 else .10) * (.6 if soft else 1) * (.8 + .4 * rng.random()), -.3)
        music *= duck

    # --- room, tape and dust -----------------------------------------------
    n = int(2.2 * SR); size = 1 << int(np.ceil(np.log2(total + n)))
    for ch in range(2):
        tail = curve(rng.normal(0, 1, n), low(2600)) * np.exp(-np.arange(n) / (.5 * SR)); tail /= np.sqrt((tail ** 2).sum())
        music[ch] += .5 * np.fft.irfft(np.fft.rfft(wet[ch], size) * np.fft.rfft(tail, size), size)[:total]
    t = np.arange(total) / SR
    warped = np.arange(total) + SR * (.0011 * np.sin(2 * np.pi * .55 * t) + .00012 * np.sin(2 * np.pi * 6.3 * t))
    out = np.stack([np.interp(warped, np.arange(total), ch) for ch in music]) + drums
    out = np.tanh(out * 1.25)
    out = np.stack([curve(ch, lambda f: low(5600, 2)(f) * high(32)(f)) for ch in out])
    dust = np.zeros(total); spots = rng.integers(0, total, int(9 * T["crackle"] * total / SR))
    dust[spots] = rng.exponential(.05, len(spots)) * rng.choice([-1, 1], len(spots))
    out += T["crackle"] * (curve(dust, lambda f: low(5000)(f) * high(700)(f)) * 1.3 + curve(rng.normal(0, .0016, total), low(4000)))
    if T["rain"]:
        for ch in range(2):
            drift = 1 + .25 * np.sin(2 * np.pi * t / 13 + ch)
            out[ch] += T["rain"] * drift * curve(rng.normal(0, 1, total), lambda f: low(2400, 1)(f) * high(350, 1)(f))

    out[:, :SR] *= np.linspace(0, 1, SR); end = int(4 * SR); out[:, -end:] *= np.linspace(1, 0, end) ** 1.5
    out *= .7 / np.abs(out).max()
    wav = HERE / (name + ".wav")
    with wave.open(str(wav), "wb") as f:
        f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR)
        f.writeframes((out.T * 32767).astype("<i2").tobytes())
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-af", "loudnorm=I=-20:TP=-2:LRA=9", "-ar", str(SR),
                    "-b:a", "64k", "-joint_stereo", "1", "-map_metadata", "-1", str(HERE / (name + ".mp3"))], check=True)
    wav.unlink()
    print(name, round(total / SR), "s")


for name in sys.argv[1:] or TRACKS: make(name)
