"""Lesson 4: frozen training snapshots, separate evaluation photos and explicit acceptance."""
import hashlib
import re
import uuid
from datetime import datetime, timezone
from . import workshop as work, dataset_library as library, course_three as three
from .workshop_storage import atomic_bytes, atomic_json, read_record

NOTE_FIELDS = ['recommendation', 'evidence', 'mistakes', 'human_check', 'next_check']


def now(): return datetime.now(timezone.utc).isoformat(timespec='microseconds')


def read(project_id):
    meta, root = three.project(project_id)
    path = root/'course-four.json'
    data = read_record(path) if path.is_file() else {
        'project_id': project_id, 'dataset_id': meta['dataset_id'], 'experiments': [], 'retired_hashes': []}
    data.setdefault('retired_hashes', [])
    if data.get('project_id') != project_id or data.get('dataset_id') != meta['dataset_id']:
        raise ValueError('项目已更换数据源，不能混用旧的第4课记录。请另建项目继续。')
    return data, root


def save(data, root):
    data['updated_at'] = now()
    atomic_json(root / 'course-four.json', data, indent=2)


def experiment(data, experiment_id):
    item = next((e for e in data['experiments'] if e['id'] == experiment_id), None)
    if not item: raise ValueError('找不到这次上岗检查，请刷新项目。')
    return item


def snapshot(dataset_id, revision):
    library.version_detail(dataset_id, revision)
    return read_record(work.WORK_ROOT/dataset_id/'versions'/f'v{revision}.json')


def brief(model):
    return {**work._summary(model), 'curve': model.get('curve', []),
            'training_correct': round(model['accuracy']*model['training_count'])}


def get(project_id):
    data, _ = read(project_id)
    detail = work.project_detail(project_id)
    detail['lesson_four'] = data
    # Full weights stay in model files. The course needs only the saved score/curve.
    return detail


def create(project_id, model_id, name):
    data, root = read(project_id)
    if not isinstance(name, str) or not name.strip() or len(name) > 60:
        raise ValueError('请给这次上岗检查起一个1～60字的名称。')
    baseline = three.model_for(project_id, model_id)
    if baseline.get('validation_count', 0):
        raise ValueError('本课从第3课全部数据训练的模型开始，请选择没有内部验证划分的模型。')
    source = snapshot(data['dataset_id'], baseline['revision'])
    if len(source['samples']) > 5000: raise ValueError('本课最多使用5000张训练图片。')
    if len(data['experiments']) >= 20: raise ValueError('这个项目最多保存20次上岗检查。')
    e = {'id': uuid.uuid4().hex[:12], 'name': name.strip(), 'created_at': now(),
         'baseline': brief(baseline), 'revision': source['revision'], 'labels': list(baseline['labels']),
         'training_count': len(source['samples']), 'probes': [], 'validation': [], 'test': [],
         'sealed': False, 'candidates': {}, 'validation_results': {}, 'guess': '',
         'selected': '', 'reason': '', 'test_result': None, 'notes': {k:'' for k in NOTE_FIELDS}}
    data['experiments'].append(e); save(data, root)
    return get(project_id)


def image_path(project_id, experiment_id, pool, sample_id, *, missing_ok=False):
    data, root = read(project_id); e = experiment(data, experiment_id)
    if pool not in ['probes','validation','test'] or not re.fullmatch('[a-f0-9]{12}',sample_id):
        raise ValueError('图片编号无效。')
    if not any(r['id']==sample_id for r in e[pool]): raise ValueError('找不到这张检查照片。')
    path = root/'course-four-photos'/experiment_id/f'{sample_id}.jpg'
    if not missing_ok and not path.is_file(): raise ValueError('照片已不存在。')
    return path


def known_hashes(data):
    hashes = set(data.get('retired_hashes', []))
    previous, _ = three.read(data['project_id'])
    for row in previous['trials']: hashes.update(row['hashes'])
    for e in data['experiments']:
        for pool in ['probes','validation','test']:
            for row in e[pool]: hashes.update(row['hashes'])
    return hashes


def training_hashes(data, e):
    hashes = {r['sha256'] for r in snapshot(data['dataset_id'], e['revision'])['samples']}
    # Also reject pictures from other previously learned versions in this project.
    for model in work.project_detail(data['project_id'])['history']:
        if model.get('dataset_id') == data['dataset_id'] and model.get('dataset_version'):
            hashes.update(r['sha256'] for r in snapshot(data['dataset_id'],model['revision'])['samples'])
    for group in work.dataset_samples(data['dataset_id'],canonical=True)['classes']:
        for row in group['samples']:
            hashes.add(hashlib.sha256(work.sample_path(data['dataset_id'],row['id'],canonical=True).read_bytes()).hexdigest())
    return hashes


def add_photo(project_id, experiment_id, pool, content, truth, condition, guess=''):
    data, root = read(project_id); e = experiment(data, experiment_id)
    if pool not in ['probes','validation','test']: raise ValueError('请选择照片用途。')
    if pool == 'probes' and (e['sealed'] or e['candidates']):
        raise ValueError('已进入方案比较，请保留原有试用记录。')
    if pool != 'probes' and e['sealed']: raise ValueError('两份检查数据已固定，不能再修改。新一轮请创建新的上岗检查并另采新照片。')
    if truth not in e['labels']: raise ValueError('请选择这张图片的真实类别。')
    if not condition.strip() or len(condition)>300: raise ValueError('请填写300字以内的拍摄变化或来源说明。')
    if pool == 'probes' and guess not in ['可能认对','可能认错','还不确定']:
        raise ValueError('请先留下猜测，再让旧模型判断。')
    if len(e[pool]) >= (30 if pool=='probes' else 100): raise ValueError('本组照片已达到上限，请减少图片或另建检查。')
    jpeg, hashes = three.image(content)
    if hashes & training_hashes(data,e): raise ValueError('这张图片已用于训练或在训练数据中，请另外采集新照片。')
    if hashes & known_hashes(data): raise ValueError('这张图片已用于试用、验证或测试，不能重复放入检查数据。请另外采集。')
    sid=uuid.uuid4().hex[:12]
    row={'id':sid,'truth':truth,'condition':condition.strip(),'hashes':sorted(hashes),'created_at':now(),
         'url':f'/api/workshop/datasets/{project_id}/lesson-four/experiments/{experiment_id}/photos/{pool}/{sid}'}
    if pool=='probes':
        row.update(guess=guess,result=work.evaluate(e['baseline']['id'],content=jpeg,filename='probe.jpg'))
    folder=root/'course-four-photos'/experiment_id; folder.mkdir(parents=True,exist_ok=True)
    path=folder/f'{sid}.jpg';atomic_bytes(path,jpeg);e[pool].append(row)
    try: save(data,root)
    except Exception: path.unlink(missing_ok=True);raise
    return get(project_id)


def remove_photo(project_id, experiment_id, pool, sample_id):
    data,root=read(project_id);e=experiment(data,experiment_id)
    if pool not in ['validation','test'] or e['sealed']: raise ValueError('只能在固定数据前移除验证或测试照片。')
    path=image_path(project_id,experiment_id,pool,sample_id,missing_ok=True)
    row=next(r for r in e[pool] if r['id']==sample_id)
    data['retired_hashes']=sorted(set(data['retired_hashes'])|set(row['hashes']))
    e[pool]=[r for r in e[pool] if r['id']!=sample_id];save(data,root);path.unlink(missing_ok=True)
    return get(project_id)


def clean_overlap(data,e):
    hashes={r['sha256'] for r in snapshot(data['dataset_id'],e['revision'])['samples']}
    for pool in ['validation','test']:
        if any(set(r['hashes']) & hashes for r in e[pool]):
            raise ValueError('检查照片与固定训练版本重复，请新建检查并准备新照片。')


def seal(project_id,experiment_id):
    data,root=read(project_id);e=experiment(data,experiment_id)
    if e['sealed']: return get(project_id)
    for pool in ['validation','test']:
        if any(sum(r['truth']==label for r in e[pool])<2 for label in e['labels']):
            raise ValueError('验证和独立测试两组数据都需要每类至少2张新照片，课堂建议每类5张以上。')
        folder = root / 'course-four-photos' / experiment_id
        if any(not (folder / f'{row["id"]}.jpg').is_file() for row in e[pool]):
            raise ValueError('检查照片已缺失，请先移除缺失的记录并补拍新照片。')
    clean_overlap(data,e);e['sealed']=True;e['sealed_at']=now();save(data,root)
    return get(project_id)


def train(project_id,experiment_id,slot,epochs,progress=None):
    data,root=read(project_id);e=experiment(data,experiment_id)
    if not e['sealed']: raise ValueError('先准备并固定两份检查数据。')
    if slot not in ['a','b'] or slot in e['candidates']: raise ValueError('这个方案已训练，请保留成绩；需要重新比较可创建新的上岗检查。')
    if type(epochs) is not int or not 1<=epochs<=300: raise ValueError('训练轮次应为1～300的整数。')
    clean_overlap(data,e)
    source=snapshot(data['dataset_id'],e['revision'])
    rows=[{'label':r['label'],'sample_id':r['id'],'path':work.WORK_ROOT/data['dataset_id']/'blobs'/r['sha256']} for r in source['samples']]
    settings=work.learning.parameters({'epochs':epochs,'validation_split':0,'image_backbone':'dinov2'})
    model=work.learning.learn('image',rows,e['labels'],settings,cache_root=work.WORK_ROOT/data['dataset_id']/'feature-cache',progress=progress)
    model.update(id=uuid.uuid4().hex[:12],project_id=project_id,dataset_id=data['dataset_id'],kind='image',labels=e['labels'],
                 revision=e['revision'],sample_count=len(rows),dataset_version={k:source[k] for k in ['dataset_id','revision','name','sample_count','classes']},
                 created_at=now(),lesson_four_experiment=experiment_id,lesson_four_slot=slot)
    # Merge against fresh state: notes may have been read while the CPU worker ran.
    data,root=read(project_id);e=experiment(data,experiment_id);e['candidates'][slot]=brief(model)
    meta,_=three.project(project_id);meta.update(latest_model_id=model['id'],settings=settings,updated_at=now())
    record = root / 'course-four.json'
    previous = record.read_bytes()
    path = root / f'model-{model["id"]}.json'
    atomic_json(path, model)
    try:
        save(data, root)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    try:
        work._save_project(meta)
    except Exception:
        # Restore the experiment before discarding the candidate it points at.
        atomic_bytes(record, previous)
        path.unlink(missing_ok=True)
        raise
    return get(project_id)


def evaluate_rows(project_id,e,pool,model_id):
    rows=[]
    for row in e[pool]:
        result=work.evaluate(model_id,content=image_path(project_id,e['id'],pool,row['id']).read_bytes(),filename='check.jpg')
        rows.append({'sample_id':row['id'],'truth':row['truth'],'result':result,'correct':result['label']==row['truth']})
    correct=sum(r['correct'] for r in rows)
    return {'model_id':model_id,'correct':correct,'total':len(rows),'accuracy':correct/len(rows),
            'per_class':[{'label':label,'correct':sum(r['correct'] for r in rows if r['truth']==label),'total':sum(r['truth']==label for r in rows)} for label in e['labels']],
            'rows':rows,'evaluated_at':now()}


def validate(project_id,experiment_id,guess):
    data,root=read(project_id);e=experiment(data,experiment_id)
    if set(e['candidates'])!={'a','b'}: raise ValueError('先完成A和B两次训练。')
    if guess not in ['方案A','方案B','可能差不多','还不确定']: raise ValueError('先猜测哪个方案更可靠，再检查验证数据。')
    if e['validation_results']: return get(project_id)
    clean_overlap(data,e)
    e['validation_results']={slot:evaluate_rows(project_id,e,'validation',m['id']) for slot,m in e['candidates'].items()}
    e['guess']=guess;save(data,root);return get(project_id)


def choose(project_id,experiment_id,slot,reason):
    data,root=read(project_id);e=experiment(data,experiment_id)
    if set(e['validation_results'])!={'a','b'}: raise ValueError('先检查同一份验证数据，再选模型。')
    if slot not in ['a','b'] or not isinstance(reason,str) or not reason.strip() or len(reason)>1000:
        raise ValueError('请选择方案并填写1000字以内的选择依据。')
    if e['test_result']: raise ValueError('本次独立验收已完成，选定模型和选择依据已固定。不能用测试成绩反复挑模型。')
    e.update(selected=slot,reason=reason.strip());save(data,root);return get(project_id)


def test(project_id,experiment_id):
    data,root=read(project_id);e=experiment(data,experiment_id)
    if not e['selected'] or not e['reason']: raise ValueError('先保存推荐方案和选择依据，再独立验收。')
    if not e['test_result']:
        clean_overlap(data,e);e['test_result']=evaluate_rows(project_id,e,'test',e['candidates'][e['selected']]['id']);save(data,root)
    return get(project_id)


def notes(project_id,experiment_id,payload):
    data,root=read(project_id);e=experiment(data,experiment_id)
    for key in NOTE_FIELDS:
        value=payload.get(key,'')
        if not isinstance(value,str) or len(value)>1000: raise ValueError('检查卡每项最多1000字。')
        e['notes'][key]=value.strip()
    save(data,root);return get(project_id)
