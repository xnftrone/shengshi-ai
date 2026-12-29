"""CPU transfer learning and small trainable classifiers; no training framework."""
import hashlib
import io
import json
import re
from collections import Counter
from functools import lru_cache

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

from .catalog import CHECKPOINTS
from .workshop_audio import audio_feature
from .workshop_text import bge_feature

FEATURE_MODEL = CHECKPOINTS / 'workshop_mobilenet_features.onnx'
FEATURE_MODELS = {'mobilenet': FEATURE_MODEL, 'dinov2': CHECKPOINTS / 'workshop_dinov2_features.onnx'}
DEFAULTS = {'learning_rate': .01, 'epochs': 50, 'batch_size': 16, 'validation_split': .2}


def parameters(values=None):
    result = {**DEFAULTS, **(values or {})}
    try:
        result = {'learning_rate': float(result['learning_rate']), 'epochs': int(result['epochs']),
                  'batch_size': int(result['batch_size']), 'validation_split': float(result['validation_split'])}
    except (ValueError, TypeError, OverflowError) as exc:
        raise ValueError('训练参数格式无效。') from exc
    if (not .0001 <= result['learning_rate'] <= .1 or not 1 <= result['epochs'] <= 300
            or result['batch_size'] not in (4, 8, 16, 32, 64) or result['validation_split'] not in (0, .2, .3)):
        raise ValueError('学习率应为 0.0001–0.1，训练轮次 1–300，批次大小 4/8/16/32/64，验证比例 0/20%/30%。')
    backbone = (values or {}).get('image_backbone', 'mobilenet')
    if backbone not in FEATURE_MODELS:
        raise ValueError('请选择有效的图像特征模型。')
    result['image_backbone'] = backbone
    text_backbone = (values or {}).get('text_backbone', 'tfidf')
    if text_backbone not in ('tfidf', 'bge-small-zh-v1.5'):
        raise ValueError('请选择有效的文本特征模型。')
    result['text_backbone'] = text_backbone
    return result


@lru_cache(maxsize=2)
def image_session(backbone='mobilenet'):
    path = FEATURE_MODELS[backbone]
    if not path.is_file():
        raise ValueError('缺少轻量图像特征模型，请完整复制新版 checkpoints 文件夹。')
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    try:
        return ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])
    except Exception as exc:
        raise ValueError('无法加载图像特征模型，请检查 checkpoints 中的模型文件。') from exc


def image_input(source):
    with Image.open(source) as opened:
        image = ImageOps.exif_transpose(opened).convert('RGB')
        width, height = image.size
        factor = 256 / min(width, height)
        image = image.resize((round(width * factor), round(height * factor)), Image.Resampling.BICUBIC)
        left, top = (image.width - 224) // 2, (image.height - 224) // 2
        image = image.crop((left, top, left + 224, top + 224))
        array = np.asarray(image, dtype=np.float32) / 255
    return array.transpose(2, 0, 1)[None]


def image_feature(source, backbone='mobilenet'):
    pixels = image_input(source)
    pixels = (pixels - np.array([.485, .456, .406], dtype=np.float32)[None, :, None, None]) / np.array([.229, .224, .225], dtype=np.float32)[None, :, None, None]
    session = image_session(backbone)
    feature = session.run(None, {session.get_inputs()[0].name: pixels})[0][0]
    return (feature / max(float(np.linalg.norm(feature)), 1e-8) * 10).astype(np.float32)


def text_tokens(text):
    text = re.sub(r'\s+', '', text.lower())[:4000]
    tokens = re.findall(r'[a-z0-9_]+', text)
    for size in (1, 2, 3):
        tokens.extend(text[i:i + size] for i in range(len(text) - size + 1))
    return tokens


def text_preprocessor(texts):
    frequency = Counter()
    for text in texts:
        frequency.update(set(text_tokens(text)))
    vocab = sorted(frequency, key=lambda word: (-frequency[word], word))[:6000]
    idf = [float(np.log((1 + len(texts)) / (1 + frequency[word])) + 1) for word in vocab]
    return {'vocab': vocab, 'idf': idf, 'scale': 5}


def text_feature(text, processor):
    counts = Counter(text_tokens(text))
    vector = np.array([(1 + np.log(counts[word])) * idf if counts[word] else 0
                       for word, idf in zip(processor['vocab'], processor['idf'])], dtype=np.float32)
    return vector / max(float(np.linalg.norm(vector)), 1e-8) * 5


def feature(model, text='', content=b''):
    if model['kind'] == 'image':
        return image_feature(io.BytesIO(content), model.get('backbone', 'mobilenet'))
    if model['kind'] == 'sentiment':
        if not text.strip():
            raise ValueError('请输入一条新的测试文本。')
        if model.get('text_backbone') == 'bge-small-zh-v1.5':
            return bge_feature(text)
        return text_feature(text, model['preprocessor'])
    return audio_feature(content)


def softmax(scores):
    scores = np.asarray(scores, dtype=np.float32)
    weights = np.exp(scores - scores.max(axis=-1, keepdims=True))
    return weights / weights.sum(axis=-1, keepdims=True)


def predict(model, vector):
    probabilities = softmax(vector @ np.asarray(model['weights'], dtype=np.float32) + np.asarray(model['bias'], dtype=np.float32))
    index = int(probabilities.argmax())
    return model['labels'][index], float(probabilities[index]), probabilities


def _cached_feature(path, extract):
    """A partial cache from an interrupted run must not block the next training."""
    if path is None:
        return extract()
    if path.is_file():
        try:
            vector = np.load(path, allow_pickle=False)
            if vector.ndim == 1 and vector.size and np.isfinite(vector).all():
                return vector
        except (EOFError, OSError, ValueError):
            pass
    vector = extract()
    path.parent.mkdir(exist_ok=True)
    temporary = path.with_suffix('.tmp')
    try:
        with temporary.open('wb') as stream:
            np.save(stream, vector, allow_pickle=False)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return vector


def learn(kind, rows, labels, settings, prior=None, continue_training=False, cache_root=None, progress=None):
    """Split before fitting text features; held-out rows never update the head."""
    rng = np.random.default_rng(42)
    y = np.array([labels.index(row['label']) for row in rows])
    backbone = settings.get('image_backbone', 'mobilenet')
    text_backbone = settings.get('text_backbone', 'tfidf')
    use_bge = kind == 'sentiment' and text_backbone == 'bge-small-zh-v1.5'
    expected_algorithm = {'image': backbone + '-linear-v2', 'sentiment': 'bge-small-zh-v1.5-linear-v2' if use_bge else 'char-tfidf-linear-v2', 'voice': 'audio-linear-v2'}[kind]
    can_resume = (continue_training and prior and prior.get('algorithm') == expected_algorithm and prior.get('labels') == labels
                  and prior.get('settings', {}).get('validation_split') == settings['validation_split'])
    prior_split = prior.get('split_assignments', {}) if can_resume else {}
    train_indices, validation_indices = [], []
    for index in range(len(labels)):
        indices = rng.permutation(np.flatnonzero(y == index))
        count = min(len(indices) - 1, max(1, int(len(indices) * settings['validation_split']))) if len(indices) >= 3 and settings['validation_split'] else 0
        if prior_split:
            for i in indices:
                partition = prior_split.get(rows[i]['sample_id'])
                if partition is None:
                    fraction = int(hashlib.sha256(rows[i]['sample_id'].encode()).hexdigest()[:8], 16) / 0xffffffff
                    partition = 'validation' if count and fraction < settings['validation_split'] else 'train'
                (validation_indices if partition == 'validation' else train_indices).append(i)
            if not any(y[i] == index for i in train_indices):
                raise ValueError('此类别只剩验证样本，请关闭“继续训练”重新划分。')
        else:
            validation_indices.extend(indices[:count]); train_indices.extend(indices[count:])
    train_indices, validation_indices = np.array(train_indices, dtype=int), np.array(validation_indices, dtype=int)
    processor = ({'type': 'bge-small-zh-v1.5', 'max_length': 512, 'pooling': 'cls', 'scale': 5}
                 if use_bge else text_preprocessor([rows[i]['text'] for i in train_indices]) if kind == 'sentiment' else {})
    if can_resume and kind == 'sentiment' and not use_bge:
        previous = prior['preprocessor']
        known = set(previous['vocab'])
        additional = [(word, idf) for word, idf in zip(processor['vocab'], processor['idf']) if word not in known]
        additional = additional[:max(0, 10000 - len(previous['vocab']))]
        processor = {'vocab': previous['vocab'] + [word for word, _ in additional],
                     'idf': previous['idf'] + [idf for _, idf in additional], 'scale': 5}
    vectors = []
    if progress:
        progress({'type': 'features', 'done': 0, 'total': len(rows)})
    for row_index, row in enumerate(rows):
        if kind == 'image':
            # Cache by file contents, never by name: editing/replacing a sample invalidates it.
            digest = hashlib.sha256(row['path'].read_bytes()).hexdigest()
            cache = cache_root / (backbone + '-' + digest + '.npy') if cache_root else None
            vector = _cached_feature(cache, lambda: image_feature(row['path'], backbone))
        elif kind == 'sentiment':
            if use_bge:
                digest = hashlib.sha256(row['text'].encode('utf-8')).hexdigest()
                cache = cache_root / ('bge-small-zh-v1.5-cls512-' + digest + '.npy') if cache_root else None
                vector = _cached_feature(cache, lambda: bge_feature(row['text']))
            else:
                vector = text_feature(row['text'], processor)
        else:
            vector = audio_feature(row['path'].read_bytes())
        vectors.append(vector)
        if progress and ((row_index + 1) % 10 == 0 or row_index + 1 == len(rows)):
            progress({'type': 'features', 'done': row_index + 1, 'total': len(rows)})
    x = np.array(vectors, dtype=np.float32)
    if x.shape[1] == 0:
        raise ValueError('文本没有可学习的内容，请添加有效句子。')
    weights = np.zeros((x.shape[1], len(labels)), dtype=np.float32)
    bias = np.zeros(len(labels), dtype=np.float32)
    old_weights = np.asarray(prior['weights'], dtype=np.float32) if can_resume else None
    if can_resume and old_weights.shape[1] == weights.shape[1] and old_weights.shape[0] <= weights.shape[0]:
        weights[:len(old_weights)] = old_weights; bias[:] = prior['bias']
    else:
        can_resume = False
    # Adam updates make rate, epochs and batch size real training controls.
    mw, vw, mb, vb = np.zeros_like(weights), np.zeros_like(weights), np.zeros_like(bias), np.zeros_like(bias)
    step, curve = 0, []
    best, best_loss = None, float('inf')
    def metrics(epoch):
        probabilities = softmax(x @ weights + bias)
        accuracy = float((probabilities[train_indices].argmax(axis=1) == y[train_indices]).mean())
        loss = float(-np.log(np.maximum(probabilities[train_indices, y[train_indices]], 1e-8)).mean())
        validation = float((probabilities[validation_indices].argmax(axis=1) == y[validation_indices]).mean()) if len(validation_indices) else None
        validation_loss = float(-np.log(np.maximum(probabilities[validation_indices, y[validation_indices]], 1e-8)).mean()) if len(validation_indices) else None
        point = {'epoch': epoch, 'loss': round(loss, 5), 'accuracy': round(accuracy, 4),
                 'validation_accuracy': round(validation, 4) if validation is not None else None,
                 'validation_loss': round(validation_loss, 5) if validation_loss is not None else None}
        curve.append(point)
        if progress:
            progress({'type': 'epoch', 'point': point, 'epochs': settings['epochs']})
        return validation_loss if validation_loss is not None else loss
    metrics(0)
    for epoch in range(settings['epochs']):
        order = rng.permutation(train_indices)
        for start in range(0, len(order), settings['batch_size']):
            batch = order[start:start + settings['batch_size']]
            probabilities = softmax(x[batch] @ weights + bias)
            probabilities[np.arange(len(batch)), y[batch]] -= 1
            gradient = probabilities / len(batch)
            gw = x[batch].T @ gradient + .0001 * weights
            gb = gradient.sum(axis=0)
            step += 1
            mw = .9 * mw + .1 * gw; vw = .999 * vw + .001 * gw ** 2
            mb = .9 * mb + .1 * gb; vb = .999 * vb + .001 * gb ** 2
            rate = settings['learning_rate'] * np.sqrt(1 - .999 ** step) / (1 - .9 ** step)
            weights -= rate * mw / (np.sqrt(vw) + 1e-8)
            bias -= rate * mb / (np.sqrt(vb) + 1e-8)
        validation_loss = metrics(epoch + 1)
        if validation_loss < best_loss:
            best_loss = validation_loss; best = (weights.copy(), bias.copy(), epoch + 1)
    # Retain the best validation checkpoint; without validation keep the final epoch.
    if len(validation_indices):
        weights, bias, best_epoch = best
    else:
        best_epoch = settings['epochs']
    probabilities = softmax(x @ weights + bias)
    train_accuracy = float((probabilities[train_indices].argmax(axis=1) == y[train_indices]).mean())
    validation_accuracy = float((probabilities[validation_indices].argmax(axis=1) == y[validation_indices]).mean()) if len(validation_indices) else None
    confusion = np.zeros((len(labels), len(labels)), dtype=int)
    for index in validation_indices:
        confusion[y[index], int(probabilities[index].argmax())] += 1
    return {'algorithm': expected_algorithm, 'weights': weights.round(7).tolist(), 'bias': bias.round(7).tolist(),
            'preprocessor': processor, 'accuracy': round(train_accuracy, 4), 'validation_accuracy': round(validation_accuracy, 4) if validation_accuracy is not None else None,
            'training_count': len(train_indices), 'validation_count': len(validation_indices), 'confusion_matrix': confusion.tolist(),
            'curve': curve, 'settings': settings, 'backbone': backbone if kind == 'image' else None,
            'text_backbone': text_backbone if kind == 'sentiment' else None,
            'best_epoch': best_epoch, 'resumed_from': prior['id'] if can_resume else None,
            'split_assignments': {rows[i]['sample_id']: 'validation' if i in set(validation_indices) else 'train' for i in range(len(rows))},
            'resume_note': ('已接着上次模型训练，保留原训练/验证划分。' if can_resume else '从当前样本重新训练。类别、算法或验证比例改变时需要重新开始。' if continue_training else '从当前样本开始新一轮训练。')}
