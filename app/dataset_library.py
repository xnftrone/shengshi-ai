"""Shared datasets and immutable, content-addressed training snapshots."""
import hashlib
import json
import re
import shutil
import uuid
from datetime import datetime, timezone

from . import workshop as work
from .workshop_storage import atomic_bytes, atomic_json, read_record


def source(dataset_id):
    if not re.fullmatch(r'[a-f0-9]{12}', dataset_id):
        raise ValueError('数据集编号无效。')
    path = work.WORK_ROOT / dataset_id
    if not (path / 'dataset.json').is_file() or path.is_symlink():
        raise ValueError('找不到这个数据集。')
    return work._read_metadata(path / 'dataset.json')


def references(dataset_id):
    result = []
    for item in work.list_datasets():
        current = item.get('dataset_id', item['id']) == dataset_id
        historical = any(run.get('dataset_id') == dataset_id for run in work.project_detail(item['id'])['history'])
        if current or historical:
            result.append({'id': item['id'], 'name': item['name'], 'current': current,
                           'training_count': item['training_count']})
    return result


def list_library():
    projects = work.list_datasets()
    histories = {p['id']: work.project_detail(p['id'])['history'] for p in projects}
    result = []
    for path in work.WORK_ROOT.glob('*/dataset.json'):
        try:
            meta = source(path.parent.name)
            samples = work.dataset_samples(meta['id'], canonical=True)
            groups = samples['classes']
            result.append({**meta, 'class_count': len(groups), 'sample_count': len(samples['images']) if meta['kind'] == 'detection' else sum(len(g['samples']) for g in groups),
                           'references': [{'id': p['id'], 'name': p['name'], 'current': p.get('dataset_id', p['id']) == meta['id']}
                                          for p in projects if p.get('dataset_id', p['id']) == meta['id']
                                          or any(run.get('dataset_id') == meta['id'] for run in histories[p['id']])]})
        except (ValueError, OSError):
            continue
    return sorted(result, key=lambda item: item.get('updated_at', item.get('created_at', '')), reverse=True)


def detail(dataset_id):
    meta = source(dataset_id)
    result = work.dataset_samples(dataset_id, canonical=True)
    result['references'] = references(dataset_id)
    result['versions'] = []
    for path in (work.WORK_ROOT / dataset_id / 'versions').glob('v*.json'):
        try:
            snapshot = _read_snapshot(path, dataset_id)
        except ValueError:
            # A damaged historical version must not block the live dataset.
            continue
        result['versions'].append({key: snapshot[key] for key in ['revision', 'name', 'kind', 'sample_count', 'classes', 'created_at']})
    result['versions'].sort(key=lambda v: v['revision'], reverse=True)
    course_path = work.WORK_ROOT / dataset_id / 'course-lesson-two.json'
    if meta['kind'] == 'image' and course_path.is_file():
        result['course_notes'] = json.loads(course_path.read_text(encoding='utf-8'))
    return result


def rename(dataset_id, name):
    meta = source(dataset_id)
    name = work._safe(name, '')
    if not name:
        raise ValueError('请给数据集起一个名称。')
    meta['name'] = name
    meta['updated_at'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
    work._save_meta(meta)
    return meta


def create_project(dataset_id, name):
    meta = source(dataset_id)
    name = work._safe(name, '')
    if not name:
        raise ValueError('请给训练项目起一个名称。')
    project = {'id': uuid.uuid4().hex[:12], 'dataset_id': dataset_id, 'name': name, 'kind': meta['kind'],
               'created_at': datetime.now(timezone.utc).isoformat(timespec='microseconds')}
    work._save_project(project)
    return work.project_detail(project['id'])


def bind_project(project_id, dataset_id):
    project, _ = work._project(project_id)
    meta = source(dataset_id)
    if project['kind'] != meta['kind']:
        raise ValueError('请选择与训练项目类型一致的数据集。')
    project['dataset_id'] = dataset_id
    project['updated_at'] = datetime.now(timezone.utc).isoformat(timespec='microseconds')
    work._save_project(project)
    return work.project_detail(project_id)


def remove(dataset_id):
    meta = source(dataset_id)
    used = references(dataset_id)
    if used:
        raise ValueError('数据集仍被这些项目或其训练历史引用：' + '、'.join(item['name'] for item in used) + '。请先处理关联项目；保留训练历史的项目需要先删除，才能删除其数据集。')
    # Browsing skips unreadable projects and models. Before deleting a dataset,
    # verify the on-disk links too, including the implicit legacy project.
    projects = work.WORK_ROOT / 'projects'
    if not meta.get('library_only') and not (projects / dataset_id / 'project.json').is_file():
        raise ValueError('请先处理关联的训练项目。')
    for path in projects.glob('*/project.json'):
        project = work._read_metadata(path)
        if not project.get('deleted') and project['dataset_id'] == dataset_id:
            raise ValueError('数据集仍被训练项目引用，请先检查关联项目。')
    for root in (projects, work.WORK_ROOT):
        for path in root.glob('*/model-*.json'):
            if work._read_model(path).get('dataset_id') == dataset_id:
                raise ValueError('数据集仍被训练历史引用，请先检查关联项目。')
    target = (work.WORK_ROOT / dataset_id).resolve()
    if target.parent != work.WORK_ROOT.resolve():
        raise ValueError('数据集路径无效。')
    shutil.rmtree(target)
    return {'deleted': dataset_id}


def _read_snapshot(path, dataset_id):
    snapshot = read_record(path)
    suffixes = {'image': '.jpg', 'detection': '.jpg', 'sentiment': '.txt', 'voice': '.wav'}
    try:
        kind = snapshot['kind']
        suffix = suffixes[kind]
        groups = snapshot['classes']
        rows = snapshot['samples']
        labels = {group['label'] for group in groups}
        if (snapshot['dataset_id'] != dataset_id or type(snapshot['revision']) is not int
                or path.name != f'v{snapshot["revision"]}.json'
                or not isinstance(snapshot['name'], str) or not isinstance(snapshot['created_at'], str)
                or not isinstance(groups, list) or not isinstance(rows, list) or snapshot['sample_count'] != len(rows)
                or any(not isinstance(row['id'], str) or not re.fullmatch('[a-f0-9]{64}', row['sha256'])
                       or row['suffix'] != suffix or (kind != 'detection' and row['label'] not in labels) for row in rows)):
            raise ValueError()
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError('这个版本的样本快照不完整，请检查版本文件。') from exc
    return snapshot


def _blob_data(path):
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise ValueError('无法读取这个版本的样本文件。') from exc
    if hashlib.sha256(data).hexdigest() != path.name:
        raise ValueError('这个版本的样本文件已损坏。')
    return data


def save_version(dataset_id):
    meta = source(dataset_id)
    root = work.WORK_ROOT / dataset_id
    revision = meta.get('revision', 0)
    versions = root / 'versions'
    versions.mkdir(exist_ok=True)
    target = versions / f'v{revision}.json'
    if target.is_file():
        snapshot = _read_snapshot(target, dataset_id)
    else:
        blobs = root / 'blobs'
        blobs.mkdir(exist_ok=True)
        detail = work.dataset_samples(dataset_id, canonical=True)
        groups = detail['classes']
        rows = []
        collections = [{'label':'', 'samples':detail['images']}] if meta['kind'] == 'detection' else groups
        for group in collections:
            for sample in group['samples']:
                path = work.sample_path(dataset_id, sample['id'], canonical=True)
                data = path.read_bytes()
                digest = hashlib.sha256(data).hexdigest()
                blob = blobs / digest
                if not blob.is_file() or blob.read_bytes() != data:
                    atomic_bytes(blob, data)
                row = {'id': sample['id'], 'label': group['label'], 'sha256': digest, 'suffix': path.suffix}
                if meta['kind'] == 'detection':
                    row.update({key:sample[key] for key in ['name','width','height','status','boxes','annotation_revision']})
                rows.append(row)
        snapshot = {'dataset_id': dataset_id, 'revision': revision, 'name': meta['name'], 'kind': meta['kind'],
                    'sample_count': len(rows), 'classes': [{**{k:g[k] for k in ['id','label','color']},'count':sum(box['class_id']==g['id'] for row in rows for box in row['boxes'])} for g in groups] if meta['kind']=='detection' else [{'label': g['label'], 'count': len(g['samples'])} for g in groups],
                    'samples': rows, 'created_at': datetime.now(timezone.utc).isoformat(timespec='microseconds')}
        atomic_json(target, snapshot, indent=2)
    return {key: snapshot[key] for key in ['dataset_id', 'revision', 'name', 'sample_count', 'classes']}


def _version(dataset_id, revision):
    source(dataset_id)
    if revision < 0:
        raise ValueError('数据版本无效。')
    path = work.WORK_ROOT / dataset_id / 'versions' / f'v{revision}.json'
    if not path.is_file():
        raise ValueError('这个版本没有保存样本快照。旧版训练仍可查看记录和模型。')
    return _read_snapshot(path, dataset_id)


def version_detail(dataset_id, revision):
    snapshot = _version(dataset_id, revision)
    if snapshot['kind'] == 'detection':
        images = [{**row,'url':f'/api/datasets/{dataset_id}/versions/{revision}/samples/{row["id"]}'} for row in snapshot['samples']]
        return {'dataset':{**snapshot,'id':dataset_id,'detection_classes':snapshot['classes']},
                'classes':[{**row,'samples':[]} for row in snapshot['classes']], 'images':images,'read_only':True}
    groups = {item['label']: {'label': item['label'], 'samples': []} for item in snapshot['classes']}
    for item in snapshot['samples']:
        sample = {'id': item['id'], 'label': item['label']}
        if snapshot['kind'] == 'sentiment':
            sample['text'] = _blob_data(work.WORK_ROOT / dataset_id / 'blobs' / item['sha256']).decode('utf-8')
        else:
            sample['url'] = f'/api/datasets/{dataset_id}/versions/{revision}/samples/{item["id"]}'
        groups[item['label']]['samples'].append(sample)
    return {'dataset': {**snapshot, 'id': dataset_id}, 'classes': list(groups.values()), 'read_only': True}


def version_sample(dataset_id, revision, sample_id):
    snapshot = _version(dataset_id, revision)
    item = next((row for row in snapshot['samples'] if row['id'] == sample_id), None)
    if not item:
        raise ValueError('找不到这个版本的样本。')
    blob = work.WORK_ROOT / dataset_id / 'blobs' / item['sha256']
    _blob_data(blob)
    return blob, item['suffix']
