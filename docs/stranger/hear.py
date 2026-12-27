"""Make the stitched voice speak, following the back of the sheet. Usage: python3 hear.py"""
import os
import cv2
import numpy as np
from scipy.io import wavfile
from scipy.signal import stft, istft

HERE = os.path.dirname(os.path.abspath(__file__))
W, H, S = 152, 55, 16          # stitches wide, high; rectified pixels per stitch
COLS = np.arange(6, 146)
KEY_ROWS = [5, 14, 23, 32, 41] # shades 1-4, melody


def navy(img):
    b, g, r = [img[..., i].astype(int) for i in range(3)]
    return ((r < 110) & (b - r > 20) & (g < 120)).astype(np.uint8)


def rectify(img, pad=2):
    """Four-corner perspective fix, with `pad` stitches of margin kept around the border."""
    n, lab, st, _ = cv2.connectedComponentsWithStats(navy(img), 8)
    k = 1 + np.argmax(st[1:, 2] * st[1:, 3])
    y, x = np.nonzero(lab == k)
    idx = [np.argmin(x + y), np.argmax(x - y), np.argmax(x + y), np.argmin(x - y)]
    src = np.float32([[x[i], y[i]] for i in idx])
    dst = (np.float32([[0, 0], [W, 0], [W, H], [0, H]]) + pad) * S
    M = cv2.getPerspectiveTransform(src, dst)
    return cv2.warpPerspective(img, M, ((W + 2 * pad) * S, (H + 2 * pad) * S),
                               flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def fit(p, v, t, deg):
    """Polynomial through the measurements, ignoring outliers (the numbered dots on the back)."""
    keep = np.ones(len(p), bool)
    for _ in range(8):
        c = np.polynomial.Polynomial.fit(p[keep], v[keep], deg)
        res = np.abs(v - c(p))
        keep = res < max(1.5, 2.5 * np.median(res))
    return c(np.clip(t, p[keep].min(), p[keep].max())), np.sqrt(np.mean(res[keep] ** 2))


def coons(T, B, L, R, u, v):
    """Fill the inside from the values on the four edges."""
    u, v = u[None, :], v[:, None]
    c00 = (T[0] + L[0]) / 2; c10 = (T[-1] + R[0]) / 2
    c01 = (B[0] + L[-1]) / 2; c11 = (B[-1] + R[-1]) / 2
    return ((1 - v) * T[None, :] + v * B[None, :] + (1 - u) * L[:, None] + u * R[:, None]
            - ((1 - u) * (1 - v) * c00 + u * (1 - v) * c10 + (1 - u) * v * c01 + u * v * c11)).astype(np.float32)


def outer_edges(big, pad=2):
    """Step 1: make the outside edge of the border straight."""
    mask = navy(big)
    p = pad * S
    h, w = mask.shape
    res = {}
    for name, m, length in (('top', mask, W), ('bottom', mask[::-1], W),
                            ('left', mask.T, H), ('right', mask.T[::-1], H)):
        pos = np.arange(p + S, p + length * S - S)
        first = m[:, pos].argmax(0)
        ok = (m[first, pos] > 0) & (np.abs(first - p) < p * .9)
        # sample the envelope: outermost pixel within each stitch
        q = np.array([pos[i:i+S][ok[i:i+S]].mean() for i in range(0, len(pos) - S, S) if ok[i:i+S].any()])
        e = np.array([first[i:i+S][ok[i:i+S]].min() for i in range(0, len(pos) - S, S) if ok[i:i+S].any()])
        res[name] = (q, e - p)
    xs = np.arange(W * S) + .5 + p
    ys = np.arange(H * S) + .5 + p
    d = {k: fit(q, e.astype(float), xs if k in ('top', 'bottom') else ys, 5)[0] for k, (q, e) in res.items()}
    u, v = (xs - p) / (W * S), (ys - p) / (H * S)
    zx, zy = np.zeros(W * S), np.zeros(H * S)
    dy = coons(d['top'], -d['bottom'], zy, zy, u, v)
    dx = coons(zx, zx, d['left'], -d['right'], u, v)
    gx, gy = np.meshgrid(xs.astype(np.float32) - .5, ys.astype(np.float32) - .5)
    return cv2.remap(big, gx + dx, gy + dy, cv2.INTER_LINEAR)


def teeth_offsets(rect):
    """Where each tooth is, minus where it should be, in pixels."""
    mask = navy(rect)
    half = S // 2

    def centroid(cx, cy, along_x):
        x, y = int(cx * S), int(cy * S)
        dx, dy = (S, half) if along_x else (half, S)
        win = mask[y - dy:y + dy, x - dx:x + dx]
        m = cv2.moments(win, True)
        if not .25 * S * S < m['m00'] < 1.3 * S * S:
            return np.nan
        return (x - dx + m['m10'] / m['m00'] + .5 - cx * S) if along_x else (y - dy + m['m01'] / m['m00'] + .5 - cy * S)

    def teeth(n):  # every second stitch, counted from both ends
        return [i for i in range(2, n // 2, 2)] + [n - 1 - i for i in range(2, n // 2, 2)][::-1]

    out = {}
    for name, along_x, fixed, n in (('top', True, 1.5, W), ('bottom', True, H - 1.5, W),
                                    ('left', False, 1.5, H), ('right', False, W - 1.5, H)):
        p = np.array([i + .5 for i in teeth(n)])
        o = np.array([centroid(i, fixed, True) if along_x else centroid(fixed, i, False) for i in p])
        ok = ~np.isnan(o)
        out[name] = (p[ok], o[ok])
    return out


def straighten(big):
    """Step 2: stretch along each side until the teeth fall on their stitches."""
    rect = outer_edges(big)
    xs = (np.arange(W * S) + .5) / S
    ys = (np.arange(H * S) + .5) / S
    gx, gy = np.meshgrid(np.arange(W * S, dtype=np.float32), np.arange(H * S, dtype=np.float32))
    mx, my = gx.copy(), gy.copy()
    cur = rect
    stats = None
    for it in range(4):
        s = teeth_offsets(cur)
        d = {k: fit(p, o, xs if k in ('top', 'bottom') else ys, 5) for k, (p, o) in s.items()}
        if it == 3:
            stats = {k: (len(s[k][0]), round(float(d[k][1]), 2)) for k in s}
            break
        u, v = np.clip((xs - 1.5) / (W - 3), 0, 1), np.clip((ys - 1.5) / (H - 3), 0, 1)
        dx = coons(d['top'][0], d['bottom'][0], np.zeros(H * S), np.zeros(H * S), u, v)
        dy = coons(np.zeros(W * S), np.zeros(W * S), d['left'][0], d['right'][0], u, v)
        mx, my = (cv2.remap(mx, gx + dx, gy + dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE),
                  cv2.remap(my, gx + dx, gy + dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE))
        cur = cv2.remap(rect, mx, my, cv2.INTER_LINEAR)
    return cur, stats


def read(photo):
    rect, offs = straighten(rectify(cv2.imread(photo)))
    lab = cv2.cvtColor((rect.astype(np.float32) / 255), cv2.COLOR_BGR2LAB)
    m = S // 6
    cell = np.array([[lab[j*S+m:(j+1)*S-m, i*S+m:(i+1)*S-m].reshape(-1, 3).mean(0)
                      for i in range(W)] for j in range(H)])
    # references: key blocks left and right, and the bare cloth between them
    ref = []
    for cols, bare_cols in (((3, 4), (2, 5)), ((147, 148), (146, 149))):
        r = [np.median(cell[y:y+5][:, list(cols)].reshape(-1, 3), 0) for y in KEY_ROWS]
        r.append(np.median(cell[3:52][:, list(bare_cols)].reshape(-1, 3), 0))
        ref.append(np.array(r))  # order: s1 s2 s3 s4 melody bare
    t = np.clip((np.arange(W) - 3.5) / (147.5 - 3.5), 0, 1)
    refs = (1 - t)[:, None, None] * ref[0] + t[:, None, None] * ref[1]   # col x 6 x 3
    dist = np.linalg.norm(cell[:, :, None, :] - refs[None], axis=3)        # row x col x 6
    # voice: shade 0 = bare, 1..4
    dv = dist[..., [5, 0, 1, 2, 3]]
    shade = dv.argmin(2)
    two = np.sort(dv, axis=2)
    margin = two[..., 1] - two[..., 0]
    voice = shade[3:35][:, COLS][::-1]           # b=0 at bottom
    gold = (dist[..., [4, 5]].argmin(2) == 0)[38:52][:, COLS][::-1]  # r=0 at bottom
    return dict(rect=rect, voice=voice, gold=gold, margin=margin[3:35][:, COLS][::-1],
                best=two[..., 0][3:35][:, COLS][::-1], refs=ref, offs=offs, cell=cell, shade=shade)


def synth(voice, gold, sr=16000):
    hop_col = int(.025 * sr)
    n = hop_col * voice.shape[1]
    rng = np.random.default_rng(0)
    melody = [np.nonzero(gold[:, c])[0] for c in range(gold.shape[1])]
    f0 = np.array([75 * (400 / 75) ** (m.mean() / 13) if len(m) else 0 for m in melody])
    # noise, limited to the same 7600 Hz as the buzz
    spec = np.fft.rfft(rng.standard_normal(n))
    spec[np.fft.rfftfreq(n, 1 / sr) > 7600] = 0
    noise = np.fft.irfft(spec, n)
    noise /= np.sqrt(np.mean(noise ** 2))
    exc = np.zeros(n)
    phase, t = 0.0, np.arange(hop_col)
    for c, f in enumerate(f0):
        seg = slice(c * hop_col, (c + 1) * hop_col)
        if f:
            ph = phase + 2 * np.pi * f * t / sr
            k = int(7600 // f)
            exc[seg] = np.cos(np.outer(np.arange(1, k + 1), ph)).sum(0) * np.sqrt(2 / k)
            phase = (phase + 2 * np.pi * f * hop_col / sr) % (2 * np.pi)
        else:
            exc[seg] = noise[seg]
    b = np.arange(32)
    level = np.array([-59, -33.75, -22.5, -11.25, 0])[voice] - 12 * b[:, None] / 31
    mel = lambda f: 1127 * np.log(1 + f / 700)
    centres = mel(80) + (b + 1) / 33 * (mel(7000) - mel(80))
    nper, hop, nfft = 400, 80, 1024
    f, tt, Z = stft(exc, sr, window='hann', nperseg=nper, noverlap=nper - hop, nfft=nfft)
    col_t = (np.arange(voice.shape[1]) + .5) * .025
    at_f = np.array([np.interp(mel(f), centres, level[:, c]) for c in range(voice.shape[1])])  # col x freq
    gain = np.array([np.interp(tt, col_t, at_f[:, k]) for k in range(len(f))])                 # freq x time
    _, y = istft(Z * 10 ** (gain / 20), sr, window='hann', nperseg=nper, noverlap=nper - hop, nfft=nfft)
    y = y[:n]
    return (y / np.abs(y).max() * .9 * 32767).astype(np.int16), f0


if __name__ == '__main__':
    r = read(os.path.join(HERE, 'front.jpg'))
    audio, f0 = synth(r['voice'], r['gold'])
    wavfile.write(os.path.join(HERE, 'heard.wav'), 16000, audio)
    print('wrote heard.wav', len(audio) / 16000, 's')
