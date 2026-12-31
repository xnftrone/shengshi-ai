"""Offline sentence similarity using the existing workshop BGE runtime."""
import time

import numpy as np

from .workshop_text import bge_inputs, bge_session

MAX_CHARACTERS = 200
MODEL = 'BGE-small-zh-v1.5 · 本机 CPU'


def validate_texts(value):
    if not isinstance(value, dict) or not isinstance(value.get('texts'), list):
        raise ValueError('请提供要比较的句子。')
    texts = value['texts']
    if not 2 <= len(texts) <= 4:
        raise ValueError('每次比较2～4句话，第一句作为参照。')
    if any(not isinstance(text, str) or not text.strip() or len(text) > MAX_CHARACTERS for text in texts):
        raise ValueError('每句话请输入1～200字，不能只输入空格。')
    return [text.strip() for text in texts]


def cosine_scores(vectors):
    # Normalize independently of the workshop's feature scale of 5.
    vectors = np.asarray(vectors, dtype=np.float32)
    if vectors.ndim != 2 or not np.isfinite(vectors).all():
        raise ValueError('句子特征无法计算，请重试。')
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    if not np.isfinite(norms).all() or (norms < 1e-8).any():
        raise ValueError('句子特征无法计算，请换一句话重试。')
    normalized = vectors / norms
    return normalized, np.clip(normalized[1:] @ normalized[0], -1.0, 1.0)


def compare(texts):
    texts = validate_texts({'texts': texts})
    started = time.perf_counter()
    inputs = bge_inputs(texts)
    if (inputs['attention_mask'].sum(axis=1) >= 512).any():
        raise ValueError('这句话分词后过长，请缩短后重试。')
    outputs = bge_session().run(['last_hidden_state'], inputs)
    hidden = np.asarray(outputs[0]) if outputs else np.empty(0)
    if hidden.ndim != 3 or hidden.shape[0] != len(texts) or not hidden.shape[1]:
        raise ValueError('句子特征不完整，请重试。')
    normalized, scores = cosine_scores(hidden[:, 0, :])
    return {
        'model': MODEL, 'dimension': int(normalized.shape[1]), 'reference': texts[0],
        'comparisons': [{'index': index, 'text': text, 'score': float(score)}
                        for index, (text, score) in enumerate(zip(texts[1:], scores), 1)],
        'vector_heads': normalized[:, :12].tolist(),
        'elapsed_ms': round((time.perf_counter() - started) * 1000),
        'notice': '余弦相似度范围为−1到1；它不是正确率，也不是两句话意思相同的概率。否定、数字与主体变化需要人来核对。',
    }
