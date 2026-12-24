"""Play a cloth chart. Written from FORMAT.md alone, without seeing the app's code.

    python3 docs/reader.py docs/example.txt example.wav

The example says "Do you remember that first walk we took together in Paris?"
The chart is 55 lines of digits, one a stitch: 0 bare, 1 to 4 the shades, 5 the melody thread.
Needs numpy.
"""
import sys
import wave

import numpy as np

RATE = 16000


def mel(f):
    return 1127 * np.log(1 + f / 700)


def hertz(m):
    return 700 * (np.exp(m / 1127) - 1)


CENTRES = hertz(mel(80) + np.arange(1, 33) / 33 * (mel(7000) - mel(80)))


def play(chart):
    voice = chart[3:35, 6:-6][::-1]
    line = chart[38:52, 6:-6][::-1] == 5
    cols = voice.shape[1]
    loud = np.where(voice > 0, (voice - 4) * 11.25, -59.0) - 12 * np.arange(32)[:, None] / 31
    pitch = np.where(line.any(0), 75 * (400 / 75) ** (line.argmax(0) / 13), 0)

    # A buzz where there is melody, noise where there is not.
    n = cols * 400
    rng = np.random.default_rng(1)
    voiced = np.repeat(pitch, 400) > 0
    sung = np.flatnonzero(pitch)
    f = np.interp((np.arange(n) + 0.5) / 400 - 0.5, sung, pitch[sung]) if len(sung) else np.full(n, 100.0)
    phase = 2 * np.pi * np.cumsum(f / RATE)
    buzz = sum(np.where(h * f < 7600, np.cos(h * phase + h * h * 0.02), 0) for h in range(1, 90)) * np.sqrt(4 * f / RATE)
    source = np.where(voiced, buzz, rng.normal(size=n))

    # Filter it so each moment has the loudness the cloth shows.
    size, hop = 512, 80
    window = np.hanning(size + 1)[:-1]
    freqs = np.fft.rfftfreq(size, 1 / RATE)
    source = np.pad(source, (size // 2, size))
    out = np.zeros(n + size)
    for s in range(0, n, hop):
        c = np.clip(s / 400 - 0.5, 0, cols - 1)
        i = int(c)
        j = min(i + 1, cols - 1)
        level = loud[:, i] * (1 - (c - i)) + loud[:, j] * (c - i)
        gain = 10 ** (np.interp(mel(freqs), mel(CENTRES), level) / 20)
        gain[freqs < 60] = 0
        out[s : s + size] += np.fft.irfft(np.fft.rfft(source[s : s + size] * window) * gain) * window
    y = out[size // 2 : size // 2 + n]
    return y / np.abs(y).max() * 0.7


if __name__ == "__main__":
    rows = open(sys.argv[1]).read().split()
    sound = play(np.array([[int(c) for c in r] for r in rows]))
    with wave.open(sys.argv[2], "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((sound * 32767).astype("<i2").tobytes())
