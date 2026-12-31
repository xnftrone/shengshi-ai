"""Canonical detection images, reviewed annotations, and stable class identities."""
import io
import math
import re
import uuid
from PIL import Image, ImageOps

from .workshop_storage import atomic_bytes, atomic_json, read_record, staged_removal

COLORS = ['#8b5cf6', '#16a085', '#e87b34', '#d74b79', '#3689d6', '#879c25', '#a05cb0', '#bf742e']


def root_meta(dataset_id):
    from . import workshop as work
    root = work._dataset_path(dataset_id, resolve=False)
    meta = work._meta(dataset_id, canonical=True)
    if meta['kind'] != 'detection':
        raise ValueError('请选择目标检测数据集。')
    return root, meta


def atomic(path, value):
    atomic_json(path, value, indent=2)


def image_path(dataset_id, sample_id):
    if not re.fullmatch(r'[a-f0-9]{10}', sample_id):
        raise ValueError('图片编号无效。')
    root, _ = root_meta(dataset_id)
    path = root / 'samples' / 'images' / f'{sample_id}.jpg'
    if not path.is_file():
        raise ValueError('找不到这张图片。')
    return path


def annotation(dataset_id, sample_id):
    path = image_path(dataset_id, sample_id).with_suffix('.json')
    row = read_record(path)
    if (row.get('status') not in ('unlabeled', 'labeled', 'empty')
            or not isinstance(row.get('boxes'), list) or type(row.get('annotation_revision')) is not int
            or not {'name', 'width', 'height'} <= row.keys()):
        raise ValueError('图片标注不完整，请检查数据文件。')
    return row


def detail(dataset_id):
    root, meta = root_meta(dataset_id)
    images = []
    for path in sorted((root / 'samples' / 'images').glob('*.jpg')):
        row = annotation(dataset_id, path.stem)
        images.append({**row, 'id': path.stem, 'url': f'/api/datasets/{dataset_id}/samples/{path.stem}'})
    return {'dataset': meta, 'classes': [{**item, 'samples': []} for item in meta.get('detection_classes', [])],
            'images': images, 'annotation_counts': {state: sum(row['status'] == state for row in images)
                                                 for state in ['unlabeled', 'labeled', 'empty']}}


def add_image(dataset_id, content, filename):
    from . import workshop as work
    root, _ = root_meta(dataset_id)
    if len(list((root / 'samples' / 'images').glob('*.jpg'))) >= 1000:
        raise ValueError('CPU 教学项目最多保存 1000 张图片，请拆分数据集。')
    try:
        with Image.open(io.BytesIO(content)) as opened:
            image = ImageOps.exif_transpose(opened).convert('RGB')
            image.thumbnail((1280, 1280))
    except Exception as exc:
        raise ValueError('请上传有效的 JPG、PNG、WebP 或 BMP 图片。') from exc
    sample_id = uuid.uuid4().hex[:10]
    directory = root / 'samples' / 'images'
    directory.mkdir(exist_ok=True)
    photo = directory / f'{sample_id}.jpg'
    sidecar = photo.with_suffix('.json')
    encoded = io.BytesIO()
    image.save(encoded, format='JPEG', quality=92)
    # Readers enumerate JPEGs, so publish the annotation first.
    atomic(sidecar, {'name': str(filename or '图片').replace('\\', '/').split('/')[-1][:120],
           'width': image.width, 'height': image.height, 'status': 'unlabeled', 'boxes': [], 'annotation_revision': 0})
    try:
        atomic_bytes(photo, encoded.getvalue())
        work._touch(dataset_id, canonical=True)
    except Exception:
        photo.unlink(missing_ok=True)
        sidecar.unlink(missing_ok=True)
        raise
    return {'dataset_id': dataset_id, 'sample_id': sample_id}


def save_annotation(dataset_id, sample_id, boxes, status, expected_revision):
    from . import workshop as work
    _, meta = root_meta(dataset_id)
    previous = annotation(dataset_id, sample_id)
    if type(expected_revision) is not int or expected_revision != previous['annotation_revision']:
        raise ValueError('这张图片的标注已在其他页面修改，请重新打开后再编辑。')
    if status not in {'unlabeled', 'labeled', 'empty'} or not isinstance(boxes, list) or len(boxes) > 100:
        raise ValueError('标注状态无效，每张图最多标注 100 个框。')
    ids = {item['id'] for item in meta.get('detection_classes', [])}
    cleaned = []
    for box in boxes:
        try:
            coords = [float(box[key]) for key in ('x', 'y', 'width', 'height')]
            if type(box.get('class_id')) is not int or box['class_id'] not in ids:
                raise ValueError()
            x, y, width, height = coords
            if not all(math.isfinite(v) for v in coords) or min(x,y) < 0 or min(width,height) <= 0 or x + width > 1.000001 or y + height > 1.000001:
                raise ValueError()
            cleaned.append({'class_id': box['class_id'], **dict(zip(('x','y','width','height'),coords))})
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError('框的位置必须在图片内，且必须选择现有类别。') from exc
    if status == 'labeled' and not cleaned:
        raise ValueError('请画出目标框，或点击“确认无目标”。')
    if status == 'empty' and cleaned:
        raise ValueError('确认无目标前，请先移除所有目标框。')
    updated = {**previous, 'boxes': cleaned, 'status': status, 'annotation_revision': previous['annotation_revision'] + 1}
    sidecar = image_path(dataset_id, sample_id).with_suffix('.json')
    atomic(sidecar, updated)
    try:
        work._touch(dataset_id, canonical=True)
    except Exception:
        atomic(sidecar, previous)
        raise
    return updated


def update_class(dataset_id, label, previous='', remove=False):
    from . import workshop as work
    _, meta = root_meta(dataset_id)
    label, previous = work._safe(label,''), work._safe(previous,'')
    if not label:
        raise ValueError('请输入类别名称。')
    classes = meta.setdefault('detection_classes', [])
    existing = next((row for row in classes if row['label'] == (previous or label)),None)
    if remove:
        if existing and any(box['class_id'] == existing['id'] for row in detail(dataset_id)['images'] for box in row['boxes']):
            raise ValueError('这个类别还有标注框，请先修改或删除对应的框。')
        classes[:] = [row for row in classes if row is not existing]
    elif previous:
        if not existing:
            raise ValueError('原类别不存在，请刷新页面。')
        if any(row['label'] == label and row is not existing for row in classes):
            raise ValueError('类别名称已存在。')
        existing['label'] = label
    elif not existing:
        if len(classes) >= 30:
            raise ValueError('课堂项目最多创建 30 个类别。')
        index = meta.get('next_class_id',0)
        classes.append({'id':index,'label':label,'color':COLORS[index % len(COLORS)]})
        meta['next_class_id'] = index + 1
    work._commit_revision(meta)
    return detail(dataset_id)


def remove_image(dataset_id,sample_id):
    from . import workshop as work
    path = image_path(dataset_id,sample_id)
    with staged_removal(path, path.with_suffix('.json')):
        work._touch(dataset_id, canonical=True)
    return {'removed':sample_id}
