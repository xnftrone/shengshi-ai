"""Local CPU speaker embeddings; per-tab temporary enrollment, no raw audio saved."""
import io
import hashlib
import os
import secrets
import time
import wave
from functools import lru_cache
from threading import RLock

import numpy as np

from .catalog import CHECKPOINTS

MODEL_DIR=CHECKPOINTS/'speaker'
MODEL_NAME='3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx'
MODEL_VERSION='campplus-cn-common-v1'
TTL=2*60*60
MAX_SESSIONS=100
MAX_PROFILES=12
_sessions={}
_lock=RLock()


def native_path(name):
    path=MODEL_DIR/name
    if not path.is_file():raise FileNotFoundError(name)
    try:
        relative=os.path.relpath(path)
        if relative.isascii():return relative
    except ValueError:pass
    return str(path)


@lru_cache(maxsize=1)
def extractor():
    import sherpa_onnx
    config=sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=native_path(MODEL_NAME),num_threads=2,provider='cpu')
    if not config.validate():raise ValueError('本地声纹模型配置无效。')
    return sherpa_onnx.SpeakerEmbeddingExtractor(config)


def read_audio(content):
    if not content or len(content)>2*1024*1024:raise ValueError('录音为空或过大，请录制 2–10 秒的讲话。')
    try:
        with wave.open(io.BytesIO(content),'rb') as audio:
            rate,channels,width,frames=audio.getframerate(),audio.getnchannels(),audio.getsampwidth(),audio.getnframes()
            if width!=2 or channels not in (1,2) or not 8000<=rate<=48000 or not 2<=frames/rate<=10.05:raise ValueError()
            raw=audio.readframes(frames)
            if len(raw)!=frames*channels*width:raise ValueError()
            samples=np.frombuffer(raw,dtype='<i2').astype(np.float32).reshape(-1,channels).mean(axis=1)/32768
    except (wave.Error,EOFError,ValueError,OSError) as exc:
        raise ValueError('请使用 2–10 秒有效讲话录音；上传音频会在浏览器转成 WAV。') from exc
    rms=float(np.sqrt(np.mean(samples*samples)))
    if rms<.003:raise ValueError('这段录音太安静，请靠近麦克风、连续说几句话。')
    if float(np.mean(np.abs(samples)>.99))>.1:raise ValueError('录音音量过大且失真，请离麦克风稍远一些。')
    if rate!=16000:
        samples=np.interp(np.arange(round(len(samples)*16000/rate))*rate/16000,np.arange(len(samples)),samples).astype(np.float32)
    return samples


def speech_audio(samples):
    import sherpa_onnx
    config=sherpa_onnx.VadModelConfig(sample_rate=16000,num_threads=1,provider='cpu')
    config.silero_vad.model=native_path('silero_vad.onnx')
    config.silero_vad.window_size=512
    config.silero_vad.min_speech_duration=.25
    config.silero_vad.min_silence_duration=.3
    detector=sherpa_onnx.VoiceActivityDetector(config,buffer_size_in_seconds=20)
    # Silence tail flushes the final utterance; nothing is written to disk.
    padded=np.pad(samples,(0,16000))
    for start in range(0,len(padded),512):
        chunk=padded[start:start+512]
        detector.accept_waveform(np.pad(chunk,(0,512-len(chunk))))
    detector.flush()
    segments=[]
    while not detector.empty():
        segments.append(np.asarray(detector.front.samples,dtype=np.float32).copy())
        detector.pop()
    if not segments or sum(map(len,segments))<24000:
        raise ValueError('清晰讲话不足 1.5 秒，请在安静环境连续说 4–6 秒，避免只吹气、哼声或播放音乐。')
    return np.concatenate(segments)


def embedding(content):
    started=time.perf_counter()
    samples=read_audio(content)
    speech=speech_audio(samples)
    model=extractor();stream=model.create_stream()
    stream.accept_waveform(16000,speech);stream.input_finished()
    if not model.is_ready(stream):raise ValueError('没有提取到足够的讲话，请重新录制。')
    vector=np.asarray(model.compute(stream),dtype=np.float32)
    norm=float(np.linalg.norm(vector))
    if vector.ndim!=1 or not np.isfinite(norm) or norm<1e-6:
        raise ValueError('声纹提取未完成，请重新录制。')
    return vector/norm,{'duration':round(len(samples)/16000,2),'speech_duration':round(len(speech)/16000,2),
                        'elapsed_ms':round((time.perf_counter()-started)*1000)}


def _prune():
    current=time.monotonic()
    for token in list(_sessions):
        if current-_sessions[token]['touched']>TTL:_sessions.pop(token,None)


def create_session():
    with _lock:
        _prune()
        if len(_sessions)>=MAX_SESSIONS:raise ValueError('声纹体验人数较多，请稍后再试。')
        token=secrets.token_urlsafe(32)
        _sessions[token]={'profiles':{},'touched':time.monotonic()}
        return {'session':token,'expires_in_seconds':TTL,'storage':'temporary_server_memory'}


def _session(token):
    _prune()
    value=_sessions.get(token)
    if value is None:raise PermissionError('声纹体验已过期或服务器已重启，请重新登记。')
    value['touched']=time.monotonic()
    return value


def profiles(token):
    with _lock:
        value=_session(token)
        return {'profiles':[{'id':key,'name':row['name'],'sample_count':row['sample_count']} for key,row in value['profiles'].items()],
                'max_profiles':MAX_PROFILES}


def enroll(token,name,content,profile_id=''):
    name=(name or '').strip()
    if not name or len(name)>30:raise ValueError('请输入 1–30 字的声纹名称，例如“小明”。')
    with _lock:
        session=_session(token)
        digest=hashlib.sha256(content).hexdigest()
        if profile_id:
            old=session['profiles'].get(profile_id)
            if old is None:raise ValueError('找不到此声纹，请刷新登记列表。')
            if old['sample_count']>=3:raise ValueError('每个声纹最多登记 3 段录音，可删除后重新登记。')
            if digest in old['digests']:raise ValueError('这段录音已登记，请换一段新的讲话录音。')
        else:
            if len(session['profiles'])>=MAX_PROFILES:raise ValueError('当前体验最多登记 12 个声纹，请先删除不需要的登记。')
            if any(row['name']==name for row in session['profiles'].values()):raise ValueError('此名称已经登记，请使用“补充登记”或修改名称。')
            old=None
        vector,quality=embedding(content)
        if old is not None:
            if float(np.dot(old['vector'],vector))<.25:raise ValueError('这次录音与原声纹差异较大，请确认由同一个人讲话后重录。')
            total=old['sum']+vector;count=old['sample_count']+1
        else:
            profile_id=secrets.token_hex(8);total=vector.copy();count=1
        session['profiles'][profile_id]={'name':old['name'] if old else name,'sum':total,'vector':total/np.linalg.norm(total),'sample_count':count,
                                         'digests':(old['digests'] if old else [])+[digest]}
        return {'profile':{'id':profile_id,'name':session['profiles'][profile_id]['name'],'sample_count':count},'quality':quality}


def compare(token,profile_id,content,threshold=.5):
    if not np.isfinite(threshold) or not .2<=threshold<=.85:raise ValueError('比对阈值应在 0.20–0.85 之间。')
    with _lock:
        session=_session(token);profile=session['profiles'].get(profile_id)
        if profile is None:raise ValueError('请先登记并选择要比对的声纹。')
        vector,quality=embedding(content)
        score=float(np.clip(np.dot(profile['vector'],vector),-1,1))
        return {'profile_id':profile_id,'name':profile['name'],'similarity':round(score,4),'threshold':threshold,
                'match':score>=threshold,'near_threshold':abs(score-threshold)<.05,'quality':quality,'model':MODEL_VERSION,
                'score_note':'声纹余弦相似度，范围 -1～1；分数越高越相似，不是身份正确率。普通录音也可能被重放，仅供课堂体验。'}


def remove(token,profile_id):
    with _lock:
        session=_session(token)
        if profile_id not in session['profiles']:raise ValueError('找不到此声纹。')
        session['profiles'].pop(profile_id)
        return {'deleted':profile_id}
