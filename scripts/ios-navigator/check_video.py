"""Validate the recorded display, including the held, uncommitted Back preview."""

from itertools import groupby
from pathlib import Path
import subprocess
import sys


def frames(binary, movie):
    # Simctl uses variable frame rate, including while the gesture is held.
    # Resample in presentation time, then read a narrow band clear of chrome/links.
    result = subprocess.run([
        binary, '-v', 'error', '-xerror', '-hwaccel', 'none', '-i', str(movie),
        '-vf', 'fps=10,scale=100:200,crop=100:2:0:110', '-pix_fmt', 'rgb24',
        '-f', 'rawvideo', 'pipe:1',
    ], stdout=subprocess.PIPE, check=True, timeout=90)
    raw = result.stdout
    if not raw or len(raw) % 600:
        raise ValueError('No complete video samples')
    for offset in range(0, len(raw), 600):
        yield raw[offset:offset + 300]


def classify(row):
    def color(x):
        red, green, blue = row[x * 3:x * 3 + 3]
        if green - max(red, blue) > 130:
            return 'green'
        if blue - red > 90:
            return 'blue'
        if red - blue > 90:
            return 'orange'
        return 'other'

    left, right = color(10), color(75)
    if left == right:
        return left
    return 'split' if (left, right) == ('blue', 'orange') else 'other'


def validate(rows, control):
    # Green is opened by XCTest only after the last gesture and screenshot.
    expected = ['blue', 'orange', 'green']
    if control:
        expected[2:2] = ['split', 'orange', 'blue', 'orange']
    tick = 0
    timeline = []
    for state, samples in groupby(map(classify, rows)):
        count = sum(1 for _ in samples)
        timeline.append(f'{tick / 10:.1f}s {state} x{count}')
        if expected and state == expected[0] and (state != 'split' or count >= 4):
            print(f'PROBE: video {state} at {tick / 10:.1f}s')
            expected.pop(0)
        tick += count
    if expected:
        print('PROBE: missing', expected, 'observed', ', '.join(timeline[-24:]))
        raise ValueError('Incomplete visual evidence')
    print(f'PROBE: verified video through end marker ({tick / 10:.1f}s)')


if __name__ == '__main__':
    from imageio_ffmpeg import get_ffmpeg_exe
    validate(frames(get_ffmpeg_exe(), Path(sys.argv[1])), sys.argv[2] == 'Control')
