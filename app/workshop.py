"""Local, classroom-sized model training utilities for the workshop."""
import io
import re
import uuid
import shutil
import os
from datetime import datetime, timezone
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from PIL import Image

from .catalog import ROOT
from .workshop_audio import audio_feature
from .workshop_storage import atomic_json, read_record, staged_removal
from . import workshop_learning as learning

# A copied portable application must never carry classroom business records.
# Keep runtime projects beside, rather than inside, the portable application.
DATA_ROOT = Path(os.environ['ZHIJUE_DATA_DIR']).expanduser().resolve() if os.environ.get('ZHIJUE_DATA_DIR') else (
    ROOT.parent / '知觉AI业务数据' if (ROOT / 'runtime' / 'python.exe').is_file() else ROOT / 'data')
WORK_ROOT = DATA_ROOT / 'workshops'
WORK_ROOT.mkdir(parents=True, exist_ok=True)


def _safe(value, default='未命名'):
    value = re.sub(r'[^\w\-\u4e00-\u9fff ]+', '', (value or '').strip())[:40]
    return value or default


def _read_metadata(path):
    value = read_record(path)
    if (value.get('id') != path.parent.name or not isinstance(value.get('name'), str)
            or value.get('kind') not in ('image', 'sentiment', 'voice', 'detection')
            or type(value.get('revision', 0)) is not int
            or not isinstance(value.get('updated_at', value.get('created_at', '')), str)
            or (path.name == 'project.json' and not isinstance(value.get('dataset_id'), str))):
        raise ValueError('数据集或训练项目记录不完整，请检查数据文件。')
    return value


def _dataset_path(dataset_id, resolve=True):
    if not re.fullmatch(r'[a-f0-9]{12}', dataset_id):
        raise ValueError('数据集编号无效。')
    reference = WORK_ROOT / 'projects' / dataset_id / 'project.json'
    if resolve and reference.is_file():
        project = _read_metadata(reference)
        if project.get('deleted'):
            raise ValueError('这个训练项目已删除。')
        dataset_id = project['dataset_id']
        if not re.fullmatch(r'[a-f0-9]{12}', dataset_id):
            raise ValueError('数据集引用无效。')
    path = WORK_ROOT / dataset_id
    if not path.is_dir():
        raise ValueError('找不到这个数据集。')
    return path


def _meta(dataset_id, canonical=False):
    path = _dataset_path(dataset_id, resolve=not canonical) / 'dataset.json'
    return _read_metadata(path)


def _save_meta(meta):
    target = _dataset_path(meta['id'], resolve=False) / 'dataset.json'
    atomic_json(target, meta, indent=2)


def _project(dataset_id):
    _dataset_path(dataset_id)
    reference = WORK_ROOT / 'projects' / dataset_id / 'project.json'
    if reference.is_file():
        project = _read_metadata(reference)
        if project.get('deleted'):
            raise ValueError('这个训练项目已删除。')
        return project, reference.parent
    meta = _meta(dataset_id)
    if meta.get('library_only'):
        raise ValueError('请先用这个数据集创建一个训练项目。')
    return {**meta, 'dataset_id': meta['id'], 'legacy': True}, WORK_ROOT / dataset_id


def _save_project(project):
    if project.get('legacy'):
        # Keep dataset names and project names independent after the first edit.
        project = {**project, 'legacy': False}
    path = WORK_ROOT / 'projects' / project['id']
    path.mkdir(parents=True, exist_ok=True)
    atomic_json(path / 'project.json', project, indent=2)


def _commit_revision(meta):
    meta['revision'] = meta.get('revision', 0) + 1
    meta['updated_at'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
    _save_meta(meta)


def _touch(dataset_id, canonical=False):
    _commit_revision(_meta(dataset_id, canonical))


def _read_model(path):
    model = read_record(path)
    # A detector resume record can identify the model by algorithm alone.
    if model.get('algorithm') == 'yolo11n-detection-v2':
        model.setdefault('kind', 'detection')
    if (model.get('id') != path.stem.removeprefix('model-')
            or model.get('kind') not in ('image', 'sentiment', 'voice', 'detection')
            or not isinstance(model.get('created_at', ''), str)):
        raise ValueError('模型记录不完整，请检查数据文件。')
    return model


def _summary(model):
    keys = ('id', 'dataset_id', 'kind', 'labels', 'sample_count', 'accuracy', 'validation_accuracy', 'training_count',
            'validation_count', 'settings', 'created_at', 'algorithm', 'backbone', 'text_backbone', 'revision', 'resumed_from', 'resume_note', 'best_epoch', 'project_id', 'dataset_version', 'metrics')
    return {key: model[key] for key in keys if key in model}


def project_detail(dataset_id):
    project, model_root = _project(dataset_id)
    detail = dataset_samples(dataset_id)
    source = detail['dataset']
    detail['source'] = source
    detail['dataset'] = {**project, 'id': dataset_id, 'dataset_id': source['id'], 'dataset_name': source['name'],
                         'revision': source.get('revision', 0)}
    history = []
    paths = list(model_root.glob('model-*.json'))
    # Old project models stay in their original folder after a metadata edit.
    if (WORK_ROOT / dataset_id / 'dataset.json').is_file() and model_root != WORK_ROOT / dataset_id:
        paths.extend((WORK_ROOT / dataset_id).glob('model-*.json'))
    for path in paths:
        try:
            model = _read_model(path)
            model.setdefault('created_at', datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat())
            history.append(_summary(model))
        except (ValueError, OSError):
            continue
    history.sort(key=lambda item: item.get('created_at', ''), reverse=True)
    detail['history'] = history
    detail['latest_model'] = next((item for item in history if item['id'] == detail['dataset'].get('latest_model_id')), history[0] if history else None)
    detail['model_current'] = bool(detail['latest_model'] and detail['latest_model'].get('dataset_id') == source['id']
                                   and detail['latest_model'].get('revision', 0) == source.get('revision', 0))
    return detail


def rename_project(dataset_id, name):
    name = _safe(name, '')
    if not name:
        raise ValueError('请给项目起一个名称。')
    meta, _ = _project(dataset_id); meta['name'] = name
    meta['updated_at'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
    _save_project(meta)
    return project_detail(dataset_id)['dataset']


def delete_project(dataset_id):
    project, model_root = _project(dataset_id)
    roots = {model_root}
    if (WORK_ROOT / dataset_id / 'dataset.json').is_file():
        roots.add(WORK_ROOT / dataset_id)
    models = [path for root in roots for path in root.glob('model-*.json')]
    model_ids = {path.stem.removeprefix('model-') for path in models}
    for path in WORK_ROOT.glob('share-*.json'):
        try:
            if read_record(path).get('model_id') in model_ids:
                path.unlink()
        except (OSError, ValueError):
            continue
    for path in models:
        # Detector weights are classroom business data belonging to this model.
        artifacts = path.parent / ('detector-' + path.stem.removeprefix('model-'))
        if artifacts.is_dir() and artifacts.resolve().parent == path.parent.resolve():
            shutil.rmtree(artifacts)
        path.unlink()
    for root in roots:
        for artifact in root.glob('detector-*'):
            if re.fullmatch(r'detector-[a-f0-9]{12}',artifact.name) and artifact.is_dir() and artifact.resolve().parent==root.resolve():
                shutil.rmtree(artifact)
    _save_project({**project, 'deleted': True, 'legacy': False})
    return {'deleted': dataset_id, 'dataset_preserved': project['dataset_id']}


def list_datasets():
    result = []
    ids = {path.name for path in WORK_ROOT.iterdir() if path.is_dir() and (path / 'dataset.json').is_file()}
    ids.update(path.parent.name for path in (WORK_ROOT / 'projects').glob('*/project.json'))
    for project_id in sorted(ids):
        if re.fullmatch(r'[a-f0-9]{12}', project_id):
            try:
                detail = project_detail(project_id)
                meta = detail['dataset']
                meta['sample_count'] = len(detail['images']) if meta['kind'] == 'detection' else sum(len(group['samples']) for group in detail['classes'])
                meta['training_count'] = len(detail['history'])
                meta['latest_model'] = detail['latest_model']
                meta['model_current'] = detail['model_current']
                result.append(meta)
            except (OSError, ValueError):
                continue
    return sorted(result, key=lambda item: item.get('updated_at', item.get('created_at', '')), reverse=True)


def create_dataset(name, kind, library_only=False):
    if kind not in {'image', 'sentiment', 'voice', 'detection'}:
        raise ValueError('请选择有效的训练类型。')
    name = _safe(name, '')
    if not name:
        raise ValueError('请先给训练项目起一个名称。')
    dataset_id = uuid.uuid4().hex[:12]
    path = WORK_ROOT / dataset_id
    (path / 'samples').mkdir(parents=True)
    meta = {'id': dataset_id, 'name': name, 'kind': kind, 'revision': 0, 'created_at': datetime.now(timezone.utc).isoformat(timespec='seconds')}
    if library_only:
        meta['library_only'] = True
    _save_meta(meta)
    return {**meta, 'sample_count': 0}


def add_sample(dataset_id, label, text='', filename='', content=b'', canonical=False):
    meta = _meta(dataset_id, canonical)
    if meta['kind'] == 'detection':
        from .detection_data import add_image
        return add_image(meta['id'], content, filename)
    label = _safe(label, '')
    if not label or label in {'.', '..'}:
        raise ValueError('样本类别不能为空。')
    if not text and not content:
        raise ValueError('样本内容不能为空。')
    sample_id = uuid.uuid4().hex[:10]
    directory = WORK_ROOT / meta['id'] / 'samples' / label
    new_class = not directory.exists()
    try:
        return _add_sample(dataset_id, canonical, meta, label, sample_id, text, content)
    except Exception:
        # A failed revision must not expose a new sample or an empty class.
        suffix = {'image': '.jpg', 'voice': '.wav', 'sentiment': '.txt'}[meta['kind']]
        (directory / (sample_id + suffix)).unlink(missing_ok=True)
        if new_class and directory.is_dir() and not any(directory.iterdir()):
            directory.rmdir()
        raise


def _add_sample(dataset_id, canonical, meta, label, sample_id, text, content):
    sample_dir = _dataset_path(dataset_id, resolve=not canonical) / 'samples' / label
    sample_dir.mkdir(parents=True, exist_ok=True)
    if meta['kind'] == 'image':
        if not content:
            raise ValueError('图片分类器需要上传图片。')
        try:
            with Image.open(__import__('io').BytesIO(content)) as image:
                image = image.convert('RGB')
                image.thumbnail((1024, 1024))
                image.save(sample_dir / f'{sample_id}.jpg', quality=90)
        except Exception as exc:
            raise ValueError('图片无法读取，请换一张 JPG、PNG 或 WebP 图片。') from exc
    elif meta['kind'] == 'voice':
        audio_feature(content)
        (sample_dir / f'{sample_id}.wav').write_bytes(content)
    else:
        if not text.strip() or len(text) > 20000:
            raise ValueError('每条文本应为 1–20000 个字符。')
        (sample_dir / f'{sample_id}.txt').write_text(text.strip(), encoding='utf-8')
    _touch(dataset_id, canonical)
    return {'dataset_id': dataset_id, 'label': label, 'sample_id': sample_id}


def dataset_samples(dataset_id, canonical=False):
    meta = _meta(dataset_id, canonical)
    if meta['kind'] == 'detection':
        from .detection_data import detail
        return detail(meta['id'])
    root = _dataset_path(dataset_id, resolve=not canonical) / 'samples'
    groups = []
    for label in sorted(root.iterdir()):
        if not label.is_dir():
            continue
        samples = []
        suffix = {'image': '.jpg', 'sentiment': '.txt', 'voice': '.wav'}[meta['kind']]
        for path in sorted(label.glob('*' + suffix)):
            sample = {'id': path.stem, 'label': label.name}
            if suffix == '.txt':
                sample['text'] = path.read_text(encoding='utf-8')
            else:
                sample['url'] = f'/api/datasets/{dataset_id}/samples/{path.stem}' if canonical else f'/api/workshop/datasets/{dataset_id}/samples/{path.stem}'
            samples.append(sample)
        groups.append({'label': label.name, 'samples': samples})
    return {'dataset': meta, 'classes': groups}


def sample_path(dataset_id, sample_id, canonical=False):
    meta = _meta(dataset_id,canonical)
    if meta['kind'] == 'detection':
        from .detection_data import image_path
        return image_path(meta['id'],sample_id)
    if not re.fullmatch(r'[a-f0-9]{10}', sample_id):
        raise ValueError('样本编号无效。')
    for path in (_dataset_path(dataset_id, resolve=not canonical) / 'samples').glob('*/*'):
        if path.stem == sample_id and path.is_file():
            return path
    raise ValueError('找不到这个样本。')


def remove_sample(dataset_id, sample_id, canonical=False):
    meta = _meta(dataset_id,canonical)
    if meta['kind'] == 'detection':
        from .detection_data import remove_image
        return remove_image(meta['id'],sample_id)
    path = sample_path(dataset_id, sample_id, canonical)
    with staged_removal(path):
        _commit_revision(meta)
    return {'removed': sample_id}


def update_class(dataset_id, label, previous='', remove=False, canonical=False):
    meta = _meta(dataset_id,canonical)
    if meta['kind'] == 'detection':
        from .detection_data import update_class as update
        return update(meta['id'],label,previous,remove)
    root = _dataset_path(dataset_id, resolve=not canonical) / 'samples'
    label = _safe(label, '')
    if not label or label in {'.', '..'}:
        raise ValueError('请输入类别名称。')
    target = root / label
    if remove:
        if target.is_dir():
            if any(target.iterdir()):
                raise ValueError('请先删除该类别中的样本。')
            target.rmdir()
    elif previous:
        previous = _safe(previous, '')
        if not previous or previous in {'.', '..'}:
            raise ValueError('原类别名称无效。')
        old = root / previous
        if old != target:
            if target.exists():
                raise ValueError('这个类别名称已经存在。')
            if old.is_dir():
                old.rename(target)
            else:
                target.mkdir()
    else:
        target.mkdir(exist_ok=True)
    _touch(dataset_id, canonical)
    return dataset_samples(dataset_id, canonical)


def _words(text):
    return re.findall(r'[\u4e00-\u9fff]|[A-Za-z0-9_]+', text.lower())


def _image_feature(path):
    with Image.open(path) as image:
        image = image.convert('RGB').resize((24, 24))
        return (np.asarray(image, dtype=np.float32) / 255.0).reshape(-1)


def _image_predict(model, path):
    feature = _image_feature(path)
    distances = {label: float(np.mean((feature - np.asarray(centroid)) ** 2)) for label, centroid in model['centroids'].items()}
    label = min(distances, key=distances.get)
    ordered = sorted(distances.values())
    confidence = 1.0 if len(ordered) < 2 else max(0.0, min(1.0, 1.0 - ordered[0] / (ordered[1] + 1e-6)))
    return label, confidence


def _text_predict(model, text):
    words = _words(text)
    scores = {}
    total = sum(model['totals'].values()) or 1
    vocab = max(1, len(model['vocab']))
    for label, counts in model['counts'].items():
        prior = (model['totals'][label] + 1) / (total + len(model['counts']))
        denom = sum(counts.values()) + vocab
        score = np.log(prior)
        for word in words:
            score += np.log((counts.get(word, 0) + 1) / denom)
        scores[label] = float(score)
    labels = sorted(scores, key=scores.get, reverse=True)
    if not labels:
        return '中性', 0.0
    margin = scores[labels[0]] - (scores[labels[1]] if len(labels) > 1 else scores[labels[0]] - 1)
    return labels[0], float(max(0.0, min(1.0, 0.5 + margin / 8)))


def _voice_predict(model, content):
    feature = audio_feature(content)
    distances = {label: float(np.sort(np.mean((np.asarray(vectors) - feature) ** 2, axis=1))[:3].mean())
                 for label, vectors in model['audio_features'].items()}
    labels = sorted(distances, key=distances.get)
    weights = np.exp(-(np.array([distances[label] for label in labels]) - distances[labels[0]]) * 5)
    scores = weights / weights.sum()
    return labels[0], float(scores[0])


def _publish_model(project, model, model_root):
    project.update(latest_model_id=model['id'], settings=model['settings'], updated_at=model['created_at'])
    try:
        _save_project(project)
    except Exception:
        # History is discovered by scanning model files, even for legacy projects.
        (model_root / f'model-{model["id"]}.json').unlink(missing_ok=True)
        if model['kind'] == 'detection' and re.fullmatch(r'[a-f0-9]{12}', model['id']):
            artifacts = model_root / ('detector-' + model['id'])
            if artifacts.is_dir() and not artifacts.is_symlink():
                shutil.rmtree(artifacts)
        raise
    return model


def train_dataset(dataset_id, settings=None, continue_training=False, progress=None):
    meta = _meta(dataset_id)
    project, model_root = _project(dataset_id)
    if meta['kind'] == 'detection':
        from .detection_training import train
        model = train(dataset_id,settings,continue_training,progress)
        return _publish_model(project, model, model_root)
    settings = learning.parameters(settings)
    root = _dataset_path(dataset_id) / 'samples'
    groups = dataset_samples(dataset_id)['classes']
    labels = [group['label'] for group in groups]
    if len(labels) < 2 or any(not group['samples'] for group in groups):
        raise ValueError('至少需要两个类别，并且每个类别都要有样本。')
    rows = []
    for group in groups:
        for sample in group['samples']:
            row = {'label': group['label'], 'sample_id': sample['id']}
            if meta['kind'] == 'sentiment':
                row['text'] = sample['text']
            else:
                row['path'] = sample_path(dataset_id, sample['id'])
            rows.append(row)
    if len(rows) > 5000:
        raise ValueError('普通电脑每个项目最多训练 5000 个样本，请拆分项目。')
    prior = None
    if continue_training and project.get('latest_model_id'):
        prior, _ = get_model(project['latest_model_id'])
        if prior.get('dataset_id') != meta['id']:
            prior = None
            continue_training = False
    from .dataset_library import save_version
    version = save_version(meta['id'])
    model = learning.learn(meta['kind'], rows, labels, settings, prior, continue_training,
                           cache_root=_dataset_path(dataset_id) / 'feature-cache', progress=progress)
    model.update({'id': uuid.uuid4().hex[:12], 'dataset_id': meta['id'], 'project_id': dataset_id, 'kind': meta['kind'],
                  'labels': labels, 'sample_count': len(rows), 'revision': meta.get('revision', 0),
                  'dataset_version': version,
                  'created_at': datetime.now(timezone.utc).isoformat(timespec='microseconds')})
    path = model_root / ('model-' + model['id'] + '.json')
    atomic_json(path, model)
    return _publish_model(project, model, model_root)


def get_model(model_id):
    if not re.fullmatch(r'[a-f0-9]{12}', model_id):
        raise ValueError('模型编号无效。')
    roots = list(WORK_ROOT.iterdir()) + list((WORK_ROOT / 'projects').glob('*'))
    for dataset in roots:
        path = dataset / f'model-{model_id}.json'
        if path.is_file():
            model = _read_model(path)
            model.setdefault('labels', list(model.get('centroids', model.get('counts', model.get('audio_features', {})))))
            return model, path.parent
    raise ValueError('找不到训练模型。')


def evaluate(model_id, text='', content=b'', filename=''):
    model, root = get_model(model_id)
    if model['kind'] == 'detection':
        from .detection_training import predict
        return predict(model,root,content)
    if model.get('algorithm', '').endswith('-v2'):
        try:
            vector = learning.feature(model, text, content)
        except Exception as exc:
            if model['kind'] == 'image':
                raise ValueError('请上传有效的测试图片。') from exc
            raise
        label, confidence, probabilities = learning.predict(model, vector)
        return {'model_id': model_id, 'label': label, 'confidence': round(confidence, 4), 'kind': model['kind'],
                'score_type': 'softmax', 'score_note': '模型相对概率，未经校准；不代表真实正确率。',
                'predictions': [{'label': name, 'score': round(float(score), 4)} for name, score in zip(model['labels'], probabilities)]}
    # Preserve previously trained classroom projects and their shared links.
    if model['kind'] == 'image':
        try:
            label, confidence = _image_predict(model, io.BytesIO(content))
        except Exception as exc:
            raise ValueError('请上传有效的测试图片。') from exc
    elif model['kind'] == 'voice':
        label, confidence = _voice_predict(model, content)
    else:
        if not text.strip():
            raise ValueError('请输入一条新的测试文本。')
        label, confidence = _text_predict(model, text)
    return {'model_id': model_id, 'label': label, 'confidence': round(confidence, 3), 'kind': model['kind'],
            'score_type': 'legacy', 'score_note': '旧版参考得分不是置信概率，建议用新版重新训练。'}


def deploy(model_id):
    model, _ = get_model(model_id)
    token = uuid.uuid4().hex[:10]
    share_file = WORK_ROOT / f'share-{token}.json'
    atomic_json(share_file, {'token': token, 'model_id': model_id})
    return {'model_id': model_id, 'token': token, 'path': f'/share/{token}', 'labels': model.get('labels', [])}


def shared_model(token):
    if not re.fullmatch(r'[a-f0-9]{10}', token):
        raise ValueError('分享编号无效。')
    path = WORK_ROOT / f'share-{token}.json'
    if not path.is_file(): raise ValueError('分享链接不存在或已失效。')
    ref = read_record(path)
    if not isinstance(ref.get('model_id'), str):
        raise ValueError('分享链接不存在或已失效。')
    model, _ = get_model(ref['model_id'])
    return {'model_id': ref['model_id'], 'kind': model['kind'], 'labels': model.get('labels', []), 'sample_count': model.get('sample_count', 0)}
