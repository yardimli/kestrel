"""Prepare hangar WAVs from licensed originals. Requires FFmpeg, numpy and soundfile."""
from pathlib import Path
import subprocess
import sys
import numpy as np
import soundfile as sf

root = Path(__file__).resolve().parent
out = root / "sounds"
out.mkdir(exist_ok=True)
rate = 24000

# Cut the mechanical lead-in before each foot plant. Compress the long
# turbine recordings in time while preserving their original pitch.
for name, start, duration, filters in [
    # Cut to the transients. Shorten the launch wash and blast decay
    # to leave room for the in-flight loop and subsequent volleys.
    ("cannon", 0.016, 0.235, ""),
    ("ricochet", 0.248, 0.395, ""),
    ("launch", 0.008, 0.98, "atempo=1.55,afade=t=out:st=0.30:d=0.30"),
    ("rocket", 0.3, 3.1, ""),
    ("strike", 0.139, 0.31, "afade=t=out:st=0.10:d=0.20"),
    ("blast", 0.817, 3.6, "atempo=1.55"),
    ("jump", 0, 0.56, ""),
    ("climb", 0, 0.28, ""),
    ("land", 0.074, 1.1, ""),
    ("crash", 0, 1.35, ""),
    ("walk", 0, 0.5, ""),
    ("run", 0.121, 0.47, ""),
    ("startup", 0, 8, "atempo=2,atempo=2,atempo=2"),
    ("shutdown", 36, 14, "atempo=2,atempo=2,atempo=2,atempo=1.25"),
    ("rotor", 0, 3, ""),
    ("ignition", 0, 0.6, ""),
    ("jet", 0, 12, ""),
]:
    if sys.argv[1:] and name not in sys.argv[1:]:
        continue
    source = root / "sound-sources" / name / "0.wav"
    args = ["ffmpeg", "-v", "error", "-ss", str(start), "-t", str(duration), "-i", str(source)]
    if filters:
        args += ["-af", filters]
    raw = subprocess.check_output(args + ["-t", str(duration), "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"])
    wave = np.frombuffer(raw, dtype="<f4").copy()
    wave -= wave.mean()
    if name == "rocket":
        # Overlap the ends of the sustained exhaust for a seamless loop.
        n = int(0.1 * rate)
        theta = np.linspace(0, np.pi / 2, n)
        wave[:n] = wave[-n:] * np.cos(theta) + wave[:n] * np.sin(theta)
        wave = wave[:-n]
    elif name in ("jet", "rotor"):
        # Keep the original loop period and smooth any tiny resampling seam.
        n = 24
        wave[:n] -= np.linspace(wave[0] - wave[-1], 0, n)
    else:
        n = int(rate * (0.04 if name in ("startup", "shutdown") else 0.003))
        wave[:n] *= np.linspace(0, 1, n)
        n = int(rate * (0.2 if name in ("startup", "shutdown","ignition") else 0.035))
        wave[-n:] *= np.linspace(1, 0, n)
    if name == "blast":
        wave = np.pad(wave, (int(0.04 * rate), 0))
    wave *= min(0.88 / np.max(abs(wave)), 0.14 / np.std(wave))
    sf.write(out / (name + ".wav"), wave, rate)
    print(name, round(len(wave)/rate,3), round(np.std(wave),3))
