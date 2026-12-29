"""Small acoustic features for student-trained sound classifiers (PCM WAV)."""
import io
import wave

import numpy as np


def audio_feature(content):
    try:
        with wave.open(io.BytesIO(content), 'rb') as source:
            rate, channels, width = source.getframerate(), source.getnchannels(), source.getsampwidth()
            frames = source.getnframes()
            if width != 2 or channels not in (1, 2) or not 8000 <= rate <= 48000 or not .15 <= frames / rate <= 6:
                raise ValueError()
            data = source.readframes(frames)
            if len(data) != frames * channels * width:
                raise ValueError()
            samples = np.frombuffer(data, dtype='<i2').astype(np.float32) / 32768
        samples = samples.reshape(-1, channels).mean(axis=1)
    except (wave.Error, EOFError, ValueError) as exc:
        raise ValueError('请使用 0.2–5 秒的有效录音；上传音频会由浏览器转换为 WAV。') from exc
    if np.max(np.abs(samples)) < .003:
        raise ValueError('这段录音太安静，请靠近麦克风再试一次。')
    # Standardize sample rate, trim silence, then compare a fixed time/frequency grid.
    samples = np.interp(np.arange(int(len(samples) * 16000 / rate)) * rate / 16000,
                        np.arange(len(samples)), samples)
    frame_size, hop = 400, 160
    samples = np.pad(samples, (0, max(0, frame_size - len(samples))))
    frames = np.lib.stride_tricks.sliding_window_view(samples, frame_size)[::hop]
    energy = np.sqrt((frames ** 2).mean(axis=1))
    active = np.flatnonzero(energy > max(.003, energy.max() * .12))
    if not len(active):
        raise ValueError('没有检测到清晰声音，请重新录制。')
    frames = frames[max(0, active[0] - 2):min(len(frames), active[-1] + 3)]
    spectrum = np.abs(np.fft.rfft(frames * np.hanning(frame_size), n=512)) ** 2
    hz_to_mel = lambda hz: 2595 * np.log10(1 + hz / 700)
    edges = 700 * (10 ** (np.linspace(hz_to_mel(80), hz_to_mel(7600), 34) / 2595) - 1)
    frequencies = np.fft.rfftfreq(512, 1 / 16000)
    filters = np.array([np.maximum(0, np.minimum((frequencies - a) / (b - a),
                                                (c - frequencies) / (c - b)))
                        for a, b, c in zip(edges, edges[1:], edges[2:])])
    bands = np.log1p(spectrum @ filters.T * 100)
    grid = np.array([np.interp(np.linspace(0, len(bands) - 1, 20), np.arange(len(bands)), bands[:, i])
                     for i in range(32)])
    grid = (grid - grid.mean()) / (grid.std() + 1e-6)
    return grid.astype(np.float32).reshape(-1)
