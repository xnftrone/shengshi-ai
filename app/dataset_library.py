"""Shared datasets and immutable, content-addressed training snapshots."""
import hashlib
import json
import re
import shutil
import uuid
from datetime import datetime, timezone

from . import workshop as work


def source(dataset_id):
    if not re.fullmatch(r'[a-f0-9]{12}', dataset_id):
        raise ValueError('数据集编号无效。')
    path = work.WORK_ROOT / dataset_id
    if not (path / 'dataset.json').is_file() or path.is_symlink():
        raise ValueError('找不到这个数据集。')
    return json.loads((path / 'dataset.json').read_text(encoding='utf-8'))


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
        snapshot = json.loads(path.read_text(encoding='utf-8'))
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
    # Projects created directly in the workshop originally share dataset.json.
    # Preserve their old display name before updating the canonical dataset.
    if (name != meta['name'] and not meta.get('library_only') and
            not (work.WORK_ROOT / 'projects' / dataset_id / 'project.json').is_file()):
        project, _ = work._project(dataset_id)
        work._save_project(project)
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
    source(dataset_id)
    used = references(dataset_id)
    if used:
        raise ValueError('数据集仍被这些项目或其训练历史引用：' + '、'.join(item['name'] for item in used) + '。请先处理关联项目；保留训练历史的项目需要先删除，才能删除其数据集。')
    target = (work.WORK_ROOT / dataset_id).resolve()
    if target.parent != work.WORK_ROOT.resolve():
        raise ValueError('数据集路径无效。')
    shutil.rmtree(target)
    return {'deleted': dataset_id}


def save_version(dataset_id):
    meta = source(dataset_id)
    root = work.WORK_ROOT / dataset_id
    revision = meta.get('revision', 0)
    versions = root / 'versions'
    versions.mkdir(exist_ok=True)
    target = versions / f'v{revision}.json'
    if target.is_file():
        snapshot = json.loads(target.read_text(encoding='utf-8'))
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
                if not blob.is_file():
                    blob.write_bytes(data)
                row = {'id': sample['id'], 'label': group['label'], 'sha256': digest, 'suffix': path.suffix}
                if meta['kind'] == 'detection':
                    row.update({key:sample[key] for key in ['name','width','height','status','boxes','annotation_revision']})
                rows.append(row)
        snapshot = {'dataset_id': dataset_id, 'revision': revision, 'name': meta['name'], 'kind': meta['kind'],
                    'sample_count': len(rows), 'classes': [{**{k:g[k] for k in ['id','label','color']},'count':sum(box['class_id']==g['id'] for row in rows for box in row['boxes'])} for g in groups] if meta['kind']=='detection' else [{'label': g['label'], 'count': len(g['samples'])} for g in groups],
                    'samples': rows, 'created_at': datetime.now(timezone.utc).isoformat(timespec='microseconds')}
        temporary = target.with_suffix('.tmp')
        temporary.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding='utf-8')
        temporary.replace(target)
    return {key: snapshot[key] for key in ['dataset_id', 'revision', 'name', 'sample_count', 'classes']}


def version_detail(dataset_id, revision):
    source(dataset_id)
    if revision < 0:
        raise ValueError('数据版本无效。')
    path = work.WORK_ROOT / dataset_id / 'versions' / f'v{revision}.json'
    if not path.is_file():
        raise ValueError('这个版本没有保存样本快照。旧版训练仍可查看记录和模型。')
    snapshot = json.loads(path.read_text(encoding='utf-8'))
    if snapshot['kind'] == 'detection':
        images = [{**row,'url':f'/api/datasets/{dataset_id}/versions/{revision}/samples/{row["id"]}'} for row in snapshot['samples']]
        return {'dataset':{**snapshot,'id':dataset_id,'detection_classes':snapshot['classes']},
                'classes':[{**row,'samples':[]} for row in snapshot['classes']], 'images':images,'read_only':True}
    groups = {item['label']: {'label': item['label'], 'samples': []} for item in snapshot['classes']}
    for item in snapshot['samples']:
        sample = {'id': item['id'], 'label': item['label']}
        if snapshot['kind'] == 'sentiment':
            sample['text'] = (work.WORK_ROOT / dataset_id / 'blobs' / item['sha256']).read_text(encoding='utf-8')
        else:
            sample['url'] = f'/api/datasets/{dataset_id}/versions/{revision}/samples/{item["id"]}'
        groups[item['label']]['samples'].append(sample)
    return {'dataset': {**snapshot, 'id': dataset_id}, 'classes': list(groups.values()), 'read_only': True}


def version_sample(dataset_id, revision, sample_id):
    version_detail(dataset_id, revision)
    path = work.WORK_ROOT / dataset_id / 'versions' / f'v{revision}.json'
    snapshot = json.loads(path.read_text(encoding='utf-8'))
    item = next((row for row in snapshot['samples'] if row['id'] == sample_id), None)
    if not item:
        raise ValueError('找不到这个版本的样本。')
    return work.WORK_ROOT / dataset_id / 'blobs' / item['sha256'], item['suffix']
