"""Synthesize the trailer soundtrack (40 s, 44.1 kHz stereo WAV) with no external assets.

Usage: python3 audio.py out.wav
Hits are aligned to the scene timings in trailer.html.
"""
import math, random, struct, sys, wave

SR = 44100
DUR = 40.0
N = int(SR * DUR)
buf = [0.0] * N
rng = random.Random(7)


def add(t0, samples, gain=1.0):
    i0 = int(t0 * SR)
    for k, v in enumerate(samples):
        i = i0 + k
        if 0 <= i < N:
            buf[i] += v * gain


def kick(dur=0.45, f0=140, f1=42):
    out = []
    ph = 0.0
    for k in range(int(dur * SR)):
        x = k / SR
        f = f1 + (f0 - f1) * math.exp(-x * 28)
        ph += 2 * math.pi * f / SR
        out.append(math.sin(ph) * math.exp(-x * 7.5))
    return out


def noise(dur, decay, lp=0.0):
    out, prev = [], 0.0
    for k in range(int(dur * SR)):
        v = rng.uniform(-1, 1)
        prev = prev * lp + v * (1 - lp)
        out.append(prev * math.exp(-k / SR * decay))
    return out


def hat():
    return noise(0.05, 70, 0.0)


def stamp():
    k = kick(0.6, 110, 35)
    n = noise(0.25, 18, 0.55)
    return [k[i] + (n[i] * 0.9 if i < len(n) else 0) for i in range(len(k))]


def click():
    return noise(0.012, 300, 0.2)


def thwack():
    k = kick(0.18, 420, 160)
    n = noise(0.08, 40, 0.3)
    return [k[i] * 0.6 + (n[i] * 0.6 if i < len(n) else 0) for i in range(len(k))]


def riser(t0, t1, gain):
    n = int((t1 - t0) * SR)
    prev = 0.0
    out = []
    for k in range(n):
        p = k / n
        lp = 0.97 - 0.6 * p
        prev = prev * lp + rng.uniform(-1, 1) * (1 - lp)
        out.append(prev * p * p)
    add(t0, out, gain)


def drone(t0, t1, f, gain):
    n = int((t1 - t0) * SR)
    out = []
    for k in range(n):
        x = k / SR
        env = min(1, x / 1.0) * min(1, (t1 - t0 - x) / 0.6)
        out.append((math.sin(2 * math.pi * f * x) + 0.5 * math.sin(2 * math.pi * f * 2.01 * x)) * env)
    add(t0, out, gain)


# S1: heartbeat and the number slam
drone(0, 4.6, 55, 0.18)
for t in (0.2, 1.2, 2.2, 3.2):
    add(t, kick(), 0.9)
riser(3.0, 4.6, 0.35)
# S2: chaos, accelerating hats and kicks
for i in range(18):
    add(4.6 + i * 0.25, kick(0.3), 0.7)
for i in range(72):
    add(4.6 + i * 0.0625, hat(), 0.18 + 0.12 * (i % 4 == 0))
# S3: the door slams
add(9.2, stamp(), 1.0)
drone(9.2, 12.0, 41, 0.22)
riser(10.6, 12.0, 0.4)
# S4: the bouncer
add(12.0, kick(0.9, 90, 30), 1.0)
for i in range(5):
    add(12.45 + i * 0.22, stamp() if i == 4 else thwack(), 0.9 if i == 4 else 0.55)
# S5: driving beat, every rejection a thwack, the finalist stamp
for i in range(20):
    t = 15.0 + i * 0.5
    add(t, kick(), 0.8)
    add(t + 0.25, hat(), 0.25)
for i in range(14):
    add(15 + 1.8 + i * 0.42 + 1.1, thwack(), 0.45)
add(23.2, stamp(), 1.0)
# S6: typing
for i in range(70):
    add(25.7 + i * 0.053 + rng.uniform(0, 0.015), click(), 0.5)
for i in range(11):
    add(25.0 + i * 0.5, kick(0.3), 0.5)
# S7: three passport stamps
for i in range(3):
    add(31.3 + i * 0.45, stamp(), 0.95)
riser(34.0, 35.4, 0.4)
# S8: end card hits
add(35.5, kick(1.2, 80, 28), 1.0)
add(36.0, stamp(), 0.9)
add(36.8, stamp(), 0.8)
drone(35.5, 40.0, 55, 0.2)

peak = max(abs(v) for v in buf) or 1.0
out = wave.open(sys.argv[1] if len(sys.argv) > 1 else "trailer.wav", "wb")
out.setnchannels(2)
out.setsampwidth(2)
out.setframerate(SR)
frames = bytearray()
for v in buf:
    s = int(max(-1, min(1, math.tanh(v / peak * 1.6) * 0.92)) * 32767)
    frames += struct.pack("<hh", s, s)
out.writeframes(bytes(frames))
out.close()
print("wrote", N / SR, "s")
