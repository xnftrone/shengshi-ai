"""Lesson two works on canonical image datasets; notes never change training versions."""
import hashlib
from datetime import datetime, timezone

from . import workshop as work
from . import dataset_library as library
from .workshop_storage import atomic_json, read_record


def image_source(dataset_id):
    meta = library.source(dataset_id)
    if meta['kind'] != 'image':
        raise ValueError('本课请选择图片分类数据集。')
    return meta


def label_name(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 40:
        raise ValueError('类别名称应为1～40个字符。')
    value = value.strip()
    if value in {'.', '..'} or work._safe(value, '') != value:
        raise ValueError('类别名称请使用中文、字母、数字、空格、短横线或下划线。')
    return value


def validate_notes(payload):
    if not isinstance(payload, dict):
        raise ValueError('数据说明格式无效。')
    result = {}
    for key in ['task', 'rule', 'variation', 'missing', 'partner']:
        value = payload.get(key, '')
        if not isinstance(value, str) or len(value) > 1000:
            raise ValueError('每项说明最多1000个字符。')
        result[key] = value.strip()
    checks = payload.get('checks', [])
    if not isinstance(checks, list) or any(v not in ['labels', 'duplicates', 'variation'] for v in checks):
        raise ValueError('检查项无效。')
    result['checks'] = list(dict.fromkeys(checks))
    return result


def create(name, first, second, task, rule):
    first, second = label_name(first), label_name(second)
    if first.casefold() == second.casefold():
        raise ValueError('请使用两个不同的类别名称。')
    notes = validate_notes({'task': task, 'rule': rule})
    if not notes['task'] or not notes['rule']:
        raise ValueError('请先填写要教AI做什么，以及分类规则。')
    meta = work.create_dataset(name, 'image', library_only=True)
    work.update_class(meta['id'], first, canonical=True)
    updated = work.update_class(meta['id'], second, canonical=True)
    save_notes(meta['id'], {**notes, 'revision': updated['dataset']['revision']})
    return detail(meta['id'])


def notes(dataset_id):
    image_source(dataset_id)
    path = work.WORK_ROOT / dataset_id / 'course-lesson-two.json'
    return read_record(path) if path.is_file() else None


def save_notes(dataset_id, payload):
    meta = image_source(dataset_id)
    data = validate_notes(payload)
    # A student can only mark the exact data revision that was actually reviewed.
    revision = payload.get('revision')
    if type(revision) is not int or revision != meta.get('revision', 0):
        raise ValueError('素材已发生变化，请刷新数据，重新检查后保存说明。')
    data.update({'dataset_id': dataset_id, 'revision': revision,
                 'saved_at': datetime.now(timezone.utc).isoformat(timespec='seconds')})
    path = work.WORK_ROOT / dataset_id / 'course-lesson-two.json'
    atomic_json(path, data, indent=2)
    return data


def detail(dataset_id):
    image_source(dataset_id)
    result = library.detail(dataset_id)
    result['course_notes'] = notes(dataset_id)
    return result


def move_sample(dataset_id, sample_id, label):
    image_source(dataset_id)
    label = label_name(label)
    root = work.WORK_ROOT / dataset_id / 'samples'
    target_dir = root / label
    if not target_dir.is_dir() or target_dir.is_symlink() or target_dir.resolve().parent != root.resolve():
        raise ValueError('目标类别不存在，请刷新后重新选择。')
    old = work.sample_path(dataset_id, sample_id, canonical=True)
    if old.parent.is_symlink() or old.resolve().parent.parent != root.resolve():
        raise ValueError('样本路径无效。')
    target = target_dir / old.name
    if old == target:
        return {'sample_id': sample_id, 'label': label}
    if target.exists():
        raise ValueError('目标类别已有相同编号的样本。')
    old.rename(target)
    try:
        work._touch(dataset_id, canonical=True)
    except Exception:
        target.rename(old)
        raise
    return {'sample_id': sample_id, 'label': label}


def audit(dataset_id):
    image_source(dataset_id)
    detail = work.dataset_samples(dataset_id, canonical=True)
    hashes = {}
    for group in detail['classes']:
        for sample in group['samples']:
            digest = hashlib.sha256(work.sample_path(dataset_id, sample['id'], canonical=True).read_bytes()).hexdigest()
            hashes.setdefault(digest, []).append({'id': sample['id'], 'label': group['label']})
    return {'revision': detail['dataset'].get('revision', 0),
            'counts': [{'label': group['label'], 'count': len(group['samples'])} for group in detail['classes']],
            'duplicates': [items for items in hashes.values() if len(items) > 1],
            'scope': '仅检查保存后文件完全相同的图片；相似照片、标签和场景变化需人工检查。'}
