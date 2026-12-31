"""Classroom handover evidence for a fixed, real image-classifier model.

Written reflections stay in page memory. Only explicitly created model runs,
photos, predictions and their provenance are persisted beside the project.
"""
import hashlib
import re
import uuid
from datetime import datetime, timezone
from . import workshop as work, course_three as three, course_four as four
from .workshop_storage import atomic_bytes, atomic_json, read_record


def now():
    return datetime.now(timezone.utc).isoformat(timespec='microseconds')


def read(project_id):
    meta, root = three.project(project_id)
    path = root / 'course-twelve.json'
    data = read_record(path) if path.is_file() else {
        'project_id': project_id, 'dataset_id': meta['dataset_id'], 'runs': [], 'retired_hashes': []}
    if data.get('project_id') != project_id or data.get('dataset_id') != meta['dataset_id']:
        raise ValueError('项目已更换数据源，请另建项目，避免混用旧验收证据。')
    return data, root


def save(data, root):
    atomic_json(root / 'course-twelve.json', data, indent=2)


def run_for(data, run_id):
    result = next((r for r in data['runs'] if r['id'] == run_id), None)
    if not result:
        raise ValueError('找不到这轮作品展示，请重新打开项目核对。')
    return result


def text(value, label, maximum=500):
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise ValueError(f'请填写{maximum}字以内的{label}。')
    return value.strip()


def history(project_id, model_id):
    data, _ = four.read(project_id)
    records = []
    for e in data['experiments']:
        for slot, model in e['candidates'].items():
            if model['id'] != model_id:
                continue
            validation = e.get('validation_results', {}).get(slot)
            test_result = e.get('test_result') if e.get('selected') == slot else None
            if validation and validation.get('model_id') != model_id:
                validation = None
            if test_result and test_result.get('model_id') != model_id:
                test_result = None
            records.append({'experiment_id': e['id'], 'name': e['name'], 'created_at': e['created_at'],
                            'validation': validation, 'test': test_result})
    return records


def get(project_id):
    data, _ = read(project_id)
    detail = work.project_detail(project_id)
    detail['history'] = [m for m in detail['history'] if m.get('kind') == 'image' and
                         m.get('algorithm', '').endswith('-v2') and m.get('dataset_id') == data['dataset_id']]
    detail['lesson_twelve'] = data
    detail['historical_checks'] = {m['id']: history(project_id, m['id']) for m in detail['history']}
    return detail


def create(project_id, model_id, reason):
    data, root = read(project_id)
    model = three.model_for(project_id, model_id)
    reason = text(reason, '选择这个模型的理由')
    if len(data['runs']) >= 30:
        raise ValueError('本项目已保留30轮展示，请另建项目继续。')
    # Read the immutable training snapshot before accepting a model for handover.
    four.snapshot(data['dataset_id'], model['revision'])
    data['runs'].append({'id': uuid.uuid4().hex[:12], 'created_at': now(),
                         'model': work._summary(model), 'reason': reason,
                         'photos': [], 'outside': [], 'sealed': False, 'result': None,
                         'used_for_improvement': False})
    save(data, root)
    return get(project_id)


def evidence_hashes(data):
    """Include earlier lessons and sibling projects using this same source data."""
    hashes = set()
    roots = [work.WORK_ROOT / data['dataset_id']]
    for path in (work.WORK_ROOT / 'projects').glob('*/project.json'):
        meta = read_record(path)
        if meta.get('dataset_id') == data['dataset_id']:
            roots.append(path.parent)
    for root in set(roots):
        for lesson in ['three', 'four', 'twelve']:
            path = root / f'course-{lesson}.json'
            if not path.is_file():
                continue
            item = read_record(path)
            if item.get('dataset_id') != data['dataset_id']:
                continue
            hashes.update(item.get('retired_hashes', []))
            rows = list(item.get('trials', []))
            for e in item.get('experiments', []):
                for pool in ['probes', 'validation', 'test']:
                    rows.extend(e[pool])
            for r in item.get('runs', []):
                rows.extend(r['photos']); rows.extend(r['outside'])
            for row in rows:
                hashes.update(row['hashes'])
    return hashes


def training_hashes(data):
    # All saved source revisions are conservatively excluded, including older
    # training versions and data shared by sibling projects.
    hashes = set()
    for path in (work.WORK_ROOT / data['dataset_id'] / 'versions').glob('v*.json'):
        hashes.update(r['sha256'] for r in read_record(path)['samples'])
    for group in work.dataset_samples(data['dataset_id'], canonical=True)['classes']:
        for row in group['samples']:
            hashes.add(hashlib.sha256(work.sample_path(data['dataset_id'], row['id'], canonical=True).read_bytes()).hexdigest())
    return hashes


def photo_path(project_id, run_id, sample_id, *, missing_ok=False):
    data, root = read(project_id); run = run_for(data, run_id)
    if not re.fullmatch('[a-f0-9]{12}', sample_id) or not any(r['id'] == sample_id for r in run['photos'] + run['outside']):
        raise ValueError('找不到这张验收照片。')
    path = root / 'course-twelve-photos' / run_id / f'{sample_id}.jpg'
    if not missing_ok and not path.is_file():
        raise ValueError('验收照片已不存在。')
    return path


def add_photo(project_id, run_id, content, pool, truth, condition, guess):
    data, root = read(project_id); run = run_for(data, run_id)
    if pool not in ['photos', 'outside']:
        raise ValueError('请选择同伴验收或范围外试用。')
    if pool == 'photos' and run['sealed']:
        raise ValueError('本轮数据已固定。请保留原结果，另开一轮并采集新照片。')
    if pool == 'photos' and truth not in run['model']['labels']:
        raise ValueError('请先核对图片的真实类别。')
    condition = text(condition, '拍摄条件或来源说明', 300)
    if pool == 'outside':
        truth = text(truth, '范围外物品名称', 80)
        if truth in run['model']['labels']:
            raise ValueError('范围外试用请使用模型没有学习过的类别。')
        guess = text(guess, '测试前的猜测', 300)
    if len(run[pool]) >= (100 if pool == 'photos' else 20):
        raise ValueError('本轮照片已达上限，请另开一轮展示。')
    jpeg, hashes = three.image(content)
    if hashes & training_hashes(data):
        raise ValueError('这张图已在训练数据或历史数据版本中，请另外拍摄新照片。')
    if hashes & evidence_hashes(data):
        raise ValueError('这张图已用于试用、验证或验收（包括本批照片），请另外采集，刷新也不能当作新试卷。')
    sid = uuid.uuid4().hex[:12]
    row = {'id': sid, 'truth': truth, 'condition': condition, 'guess': guess if pool == 'outside' else '',
           'hashes': sorted(hashes), 'created_at': now(), 'result': None,
           'url': f'/api/workshop/datasets/{project_id}/lesson-twelve/runs/{run_id}/photos/{sid}'}
    folder = root / 'course-twelve-photos' / run_id; folder.mkdir(parents=True, exist_ok=True)
    path = folder / f'{sid}.jpg'; atomic_bytes(path, jpeg); run[pool].append(row)
    try:
        save(data, root)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return get(project_id)


def remove_photo(project_id, run_id, sample_id):
    data, root = read(project_id); run = run_for(data, run_id)
    if run['sealed']:
        raise ValueError('数据已固定，不能更改真实标签或移除难题。')
    row = next((r for r in run['photos'] if r['id'] == sample_id), None)
    if not row:
        raise ValueError('只能在验收前移除已知类别照片。')
    path = photo_path(project_id, run_id, sample_id, missing_ok=True)
    data['retired_hashes'] = sorted(set(data['retired_hashes']) | set(row['hashes']))
    run['photos'].remove(row); save(data, root); path.unlink(missing_ok=True)
    return get(project_id)


def test(project_id, run_id):
    data, root = read(project_id); run = run_for(data, run_id)
    if run['result'] is not None:
        return get(project_id)  # Idempotent retries do not create fresh test scores.
    labels = run['model']['labels']
    if any(sum(row['truth'] == label for row in run['photos']) < 2 for label in labels):
        raise ValueError('同伴验收每个类别至少2张新照片，建议5张以上；请先补齐并核对真实标签。')
    three.model_for(project_id, run['model']['id'])
    training = training_hashes(data)
    if any(training.intersection(row['hashes']) for row in run['photos']):
        raise ValueError('某张验收照片已加入训练数据，请另开一轮，用新照片验收。')
    # Missing files can be replaced only before sealing. No scores exist yet.
    paths = [photo_path(project_id, run_id, photo['id']) for photo in run['photos']]
    # Seal before inference: a failed request cannot reveal scores then permit edits.
    run['sealed'] = True; save(data, root)
    rows = []
    for photo, path in zip(run['photos'], paths):
        prediction = work.evaluate(run['model']['id'], content=path.read_bytes(), filename='acceptance.jpg')
        rows.append({'id': photo['id'], 'truth': photo['truth'], 'prediction': prediction,
                     'correct': prediction['label'] == photo['truth']})
    correct = sum(row['correct'] for row in rows)
    run['result'] = {'model_id': run['model']['id'], 'completed_at': now(), 'rows': rows,
                     'correct': correct, 'total': len(rows), 'accuracy': correct / len(rows),
                     'per_class': [{'label': label, 'correct': sum(r['correct'] for r in rows if r['truth'] == label),
                                    'total': sum(r['truth'] == label for r in rows)} for label in labels]}
    save(data, root)
    return get(project_id)


def outside_test(project_id, run_id, sample_id):
    data, root = read(project_id); run = run_for(data, run_id)
    row = next((r for r in run['outside'] if r['id'] == sample_id), None)
    if not row:
        raise ValueError('请先加入范围外照片并留下猜测。')
    if row['result'] is None:
        three.model_for(project_id, run['model']['id'])
        row['result'] = work.evaluate(run['model']['id'], content=photo_path(project_id, run_id, sample_id).read_bytes(), filename='outside.jpg')
        row['tested_at'] = now(); save(data, root)
    return get(project_id)


def retire(project_id, run_id):
    data, root = read(project_id); run = run_for(data, run_id)
    if run['result'] is None:
        raise ValueError('请先完成验收。')
    run['used_for_improvement'] = True; save(data, root)
    return get(project_id)
