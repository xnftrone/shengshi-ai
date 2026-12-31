"""Bounded sentence transcription. Recordings live in request memory only."""
from functools import lru_cache
import os
import re
import time

import numpy as np
from .catalog import CHECKPOINTS

MODEL = CHECKPOINTS / 'voice_assistant'
MAX_AUDIO_BYTES = 16000 * 2 * 20

def has_speech(audio):
    import sherpa_onnx
    from .speaker import native_path
    config = sherpa_onnx.VadModelConfig(sample_rate=16000, num_threads=1, provider='cpu')
    config.silero_vad.model = native_path('silero_vad.onnx')
    config.silero_vad.window_size = 512
    config.silero_vad.min_speech_duration = .2
    config.silero_vad.min_silence_duration = .3
    detector = sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=22)
    padded = np.pad(audio, (0, 16000))
    for start in range(0, len(padded), 512):
        chunk = padded[start:start+512]
        detector.accept_waveform(np.pad(chunk, (0, 512-len(chunk))))
    detector.flush()
    return not detector.empty()

@lru_cache(maxsize=1)
def recognizer():
    import sherpa_onnx
    def path(name):
        value = MODEL / name
        if not value.is_file():
            raise FileNotFoundError(name)
        try:
            relative = os.path.relpath(value)
        except ValueError:  # Windows cannot make a relative path across drives.
            return str(value)
        return relative if relative.isascii() else str(value)
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=path('model.int8.onnx'), tokens=path('tokens.txt'),
        num_threads=2, provider='cpu', language='zh', use_itn=True)

def transcribe(pcm):
    if not 16000 <= len(pcm) <= MAX_AUDIO_BYTES or len(pcm) % 2:
        raise ValueError('请录制0.5～20秒的一句话，再点击识别。')
    audio = np.frombuffer(pcm, dtype='<i2').astype(np.float32) / 32768.
    if float(np.sqrt(np.mean(audio * audio))) < .004:
        raise ValueError('声音太轻或没有听到讲话，请靠近麦克风重试。')
    if not has_speech(audio):
        raise ValueError('没有听到清晰讲话，请在安静环境说一句，也可以直接打字。')
    start = time.monotonic()
    model = recognizer()
    stream = model.create_stream()
    stream.accept_waveform(16000, audio)
    model.decode_stream(stream)
    text = re.sub(r'<\|.*?\|>', '', stream.result.text).strip()
    if not text:
        raise ValueError('没有识别出清楚的文字，请重新说一句，也可以直接打字。')
    return {'text': text[:500], 'model': 'SenseVoiceSmall int8 · 本机CPU',
            'elapsed_ms': round((time.monotonic()-start)*1000)}
