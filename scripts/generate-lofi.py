from array import array
from math import exp, pi, sin
from pathlib import Path
from random import Random
import wave

RATE = 16000
BEAT = 0.75
LENGTH = 16 * BEAT
TRACKS = {
    "window-light": ((48, 55, 59, 62), (45, 52, 55, 59), (50, 57, 60, 64), (43, 50, 53, 57)),
    "late-library": ((45, 52, 55, 60), (41, 48, 52, 55), (48, 55, 59, 64), (43, 50, 53, 58)),
}


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def write_track(path, chords, seed):
    samples = array("h")
    noise = Random(seed)
    frequencies = [[hz(note) for note in chord] for chord in chords]
    for tick in range(round(RATE * LENGTH)):
        instant = tick / RATE
        beat = int(instant / BEAT)
        chord = frequencies[beat // 4]
        within = instant % (4 * BEAT)
        offset = instant % BEAT
        fade = min(1, within * 24, (4 * BEAT - within) * 6)
        pad = sum(sin(2 * pi * freq * within) + 0.14 * sin(4 * pi * freq * within) for freq in chord)
        melody = sin(2 * pi * chord[(beat + seed) % 4] * 2 * offset)
        keys = 0.055 * melody * exp(-5 * offset) * min(1, offset * 120)
        kick = 0.11 * sin(2 * pi * (42 * offset + 1.7 * (1 - exp(-33 * offset)))) * exp(-16 * offset) if beat % 2 == 0 else 0
        hat_offset = (instant + BEAT / 2) % BEAT
        hat = 0.027 * noise.uniform(-1, 1) * exp(-42 * hat_offset)
        value = (0.055 * pad * fade + keys + kick + hat) * min(1, instant * 80, (LENGTH - instant) * 80)
        samples.append(round(value * 32767))
    with wave.open(str(path), "wb") as track:
        track.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        track.writeframes(samples.tobytes())


if __name__ == "__main__":
    target = Path(__file__).resolve().parent.parent / "public" / "lofi"
    target.mkdir(parents=True, exist_ok=True)
    for track_number, (name, chords) in enumerate(TRACKS.items()):
        write_track(target / (name + ".wav"), chords, track_number)
