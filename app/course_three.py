"""Persistent lesson-three evidence beside a real workshop project, never in release assets."""
import hashlib
import io
import re
import uuid
from datetime import datetime, timezone
from PIL import Image, ImageOps, UnidentifiedImageError
from . import workshop as work
from . import dataset_library as library
from .workshop_storage import atomic_bytes, atomic_json, read_record

FIELDS = ['discovery', 'reason', 'change', 'observation', 'next_check']

def project(project_id):
    meta, root = work._project(project_id)
    if meta['kind'] != 'image' or meta.get('deleted'):
        raise ValueError('本课请选择仍存在的图片分类项目。')
    return meta, root

def read(project_id):
    meta, root = project(project_id)
    path = root / 'course-three.json'
    data = read_record(path) if path.is_file() else {
        'project_id': project_id, 'dataset_id': meta['dataset_id'], 'model_a': '', 'model_b': '',
        'trials': [], 'growth': {key: '' for key in FIELDS}, 'supplements': []}
    if data.get('project_id') != project_id or data.get('dataset_id') != meta['dataset_id']:
        raise ValueError('这个项目已更换数据源，原课程证据不能混用。请创建一个引用当前数据的新课程项目。')
    return data, root

def save(data, root):
    data['updated_at'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
    atomic_json(root / 'course-three.json', data, indent=2)

def create(dataset_id, name):
    if library.source(dataset_id)['kind'] != 'image':
        raise ValueError('本课需要图片分类数据集。')
    groups = work.dataset_samples(dataset_id, canonical=True)['classes']
    if len(groups) < 2 or any(not group['samples'] for group in groups):
        raise ValueError('请先准备至少两个类别，并给每个类别添加样本。')
    detail = library.create_project(dataset_id, name)
    data, root = read(detail['dataset']['id']); save(data, root)
    return get(detail['dataset']['id'])

def get(project_id):
    data, _ = read(project_id)
    result = work.project_detail(project_id)
    result['course'] = data
    result['source_notes'] = library.detail(data['dataset_id']).get('course_notes')
    return result

def model_for(project_id, model_id):
    data, _ = read(project_id)
    model, _ = work.get_model(model_id)
    if model.get('project_id') != project_id or model.get('dataset_id') != data['dataset_id'] or model.get('kind') != 'image' or not model.get('algorithm', '').endswith('-v2'):
        raise ValueError('请选择这个项目与当前数据源训练出的新版图片分类模型。')
    return model

def pin(project_id, slot, model_id):
    data, root = read(project_id)
    if slot not in ['model_a', 'model_b']:
        raise ValueError('模型方案无效。')
    model = model_for(project_id, model_id)
    if slot == 'model_a' and data['model_b'] == model_id:
        raise ValueError('方案A与方案B应来自两次不同的训练。')
    if slot == 'model_b' and (not data['model_a'] or data['model_a'] == model_id):
        raise ValueError('先保存方案A，再选择另一次训练的模型作为方案B。')
    if slot == 'model_a' and data['model_a'] and data['model_a'] != model_id and data['trials']:
        raise ValueError('已有试用记录，方案A已固定。请保留原模型，或另建一个课程项目。')
    other = data['model_b' if slot == 'model_a' else 'model_a']
    if other and set(model_for(project_id, other)['labels']) != set(model['labels']):
        raise ValueError('两个方案的类别不同，不能直接比较。请使用相同类别重新训练。')
    data[slot] = model_id; save(data, root)
    return data

def growth(project_id, payload):
    data, root = read(project_id)
    for key in FIELDS:
        value = payload.get(key, '')
        if not isinstance(value, str) or len(value) > 1000:
            raise ValueError('成长卡每项最多1000个字符。')
        data['growth'][key] = value.strip()
    save(data, root)
    return data

def image(content):
    if not content or len(content) > 8 * 1024 * 1024:
        raise ValueError('请选择8MB以内的图片。')
    try:
        with Image.open(io.BytesIO(content)) as opened:
            if opened.format not in ['JPEG', 'PNG', 'WEBP', 'BMP'] or opened.width * opened.height > 24_000_000:
                raise ValueError('请选择2400万像素以内的 JPG、PNG、WebP 或 BMP 图片。')
            picture = ImageOps.exif_transpose(opened).convert('RGB')
            picture.thumbnail((1024, 1024))
            output = io.BytesIO(); picture.save(output, 'JPEG', quality=90)
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError) as exc:
        raise ValueError('图片无法读取，请换一张有效图片。') from exc
    return output.getvalue(), {hashlib.sha256(content).hexdigest(), hashlib.sha256(output.getvalue()).hexdigest()}

def training_overlap(model, hashes):
    library.version_detail(model['dataset_id'], model['revision'])
    snapshot = read_record(work.WORK_ROOT / model['dataset_id'] / 'versions' / f'v{model["revision"]}.json')
    return any(row['sha256'] in hashes for row in snapshot['samples'])

def trial(project_id, content, truth, outside, guess, condition):
    data, root = read(project_id)
    if not data['model_a']:
        raise ValueError('请先训练并保存方案A。')
    model = model_for(project_id, data['model_a'])
    if not outside and truth not in model['labels']:
        raise ValueError('请先记录图片真实类别，类别外物品请选“其他物品”。')
    if guess not in ['能认对', '可能认错', '不确定'] or not condition.strip() or len(condition) > 300:
        raise ValueError('请先填写变化条件，并留下自己的猜测。')
    if len(data['trials']) >= 60:
        raise ValueError('每个课程项目最多保留60张试用照片，请新建项目继续探索。')
    jpeg, hashes = image(content)
    if training_overlap(model, hashes):
        raise ValueError('这张图与方案A数据中的图片完全相同，请另外拍摄或上传新照片。')
    result = work.evaluate(model['id'], content=jpeg, filename='trial.jpg')
    trial_id = uuid.uuid4().hex[:12]
    folder = root / 'course-three-trials'; folder.mkdir(exist_ok=True)
    target = folder / f'{trial_id}.jpg'; atomic_bytes(target, jpeg)
    row = {'id': trial_id, 'truth': truth if not outside else '', 'outside': outside, 'guess': guess,
           'condition': condition.strip(), 'hashes': sorted(hashes), 'model_a': model['id'],
           'results': {model['id']: result}, 'created_at': datetime.now(timezone.utc).isoformat(timespec='seconds'),
           'url': f'/api/workshop/datasets/{project_id}/lesson-three/trials/{trial_id}/image'}
    data['trials'].append(row)
    try: save(data, root)
    except Exception: target.unlink(missing_ok=True); raise
    return data

def trial_path(project_id, trial_id):
    data, root = read(project_id)
    if not re.fullmatch('[a-f0-9]{12}', trial_id) or not any(t['id'] == trial_id for t in data['trials']):
        raise ValueError('找不到这张试用照片。')
    path = root / 'course-three-trials' / f'{trial_id}.jpg'
    if not path.is_file(): raise ValueError('试用照片已不存在。')
    return path

def compare(project_id, trial_id):
    data, root = read(project_id)
    if not data['model_b']: raise ValueError('请先保存另一次训练的模型为方案B。')
    model = model_for(project_id, data['model_b'])
    row = next((t for t in data['trials'] if t['id'] == trial_id), None)
    if not row: raise ValueError('请先选择已有试用照片。')
    if training_overlap(model, set(row['hashes'])):
        raise ValueError('这张试用图已经加入方案B的数据，不能作为新照片比较。请重新拍摄另一张进行试用。')
    if model['id'] not in row['results']:
        row['results'][model['id']] = work.evaluate(model['id'], content=trial_path(project_id, trial_id).read_bytes(), filename='trial.jpg')
        save(data, root)
    return data

def supplement(project_id, content, label):
    data, root = read(project_id)
    labels = [g['label'] for g in work.dataset_samples(data['dataset_id'], canonical=True)['classes']]
    if label not in labels: raise ValueError('请选择数据中已有的类别。')
    jpeg, hashes = image(content)
    if any(hashes.intersection(t['hashes']) for t in data['trials']):
        raise ValueError('请保留试用照片用于比较，另外拍摄相关场景的照片补充数据。')
    result = work.add_sample(data['dataset_id'], label, filename='supplement.jpg', content=content, canonical=True)
    data['supplements'].append({'sample_id': result['sample_id'], 'label': label,
                                'revision': library.source(data['dataset_id']).get('revision', 0)})
    save(data, root)
    return get(project_id)
