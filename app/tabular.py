"""Small, local table experiments. Frozen data and train-only preprocessing."""
import csv
import hashlib
import io
import json
import math
import re
import shutil
import threading
import uuid
import zipfile
from datetime import datetime, timezone

import numpy as np

from . import workshop
from .workshop_storage import atomic_json, read_record

LOCK = threading.RLock()
MAX_ROWS, MAX_COLS, MAX_FILE = 5000, 40, 5 * 1024 * 1024
RECORD_FIELDS = {
    'datasets': {'name': str, 'revision': int, 'row_count': int, 'versions': list},
    'projects': {'name': str, 'dataset_id': str},
    'models': {'dataset_id': str, 'project_id': str, 'revision': int, 'preprocessor': list},
}


def root():
    return workshop.DATA_ROOT / 'tabular'


def now():
    return datetime.now(timezone.utc).isoformat(timespec='microseconds')


def name(value):
    value = str(value or '').strip()[:60]
    if not value:
        raise ValueError('请先填写名称。')
    return value


def path(kind, key):
    if kind not in {'datasets', 'projects', 'models'} or not re.fullmatch('[a-f0-9]{12}', key):
        raise ValueError('记录编号无效。')
    result = root() / kind / key
    if result.is_symlink():
        raise ValueError('记录路径无效。')
    return result


def exists(kind, key):
    return bool(re.fullmatch('[a-f0-9]{12}', key) and (path(kind, key) / 'meta.json').is_file())


def read(kind, key):
    target = path(kind, key) / 'meta.json'
    if not target.is_file():
        raise ValueError('找不到这份表格记录。')
    value = read_record(target)
    if (value.get('id') != key or not isinstance(value.get('created_at'), str)
            or not isinstance(value.get('updated_at', ''), str)
            or any(type(value.get(field)) is not expected for field, expected in RECORD_FIELDS[kind].items())
            or (kind == 'models' and not all(isinstance(field, dict) for field in value['preprocessor']))):
        raise ValueError('这份表格记录不完整，请检查数据文件。')
    return value


def write(kind, value):
    folder = path(kind, value['id'])
    folder.mkdir(parents=True, exist_ok=True)
    atomic_json(folder / 'meta.json', value)


def listing(kind, strict=False):
    records = []
    for item in (root() / kind).glob('*/meta.json'):
        try:
            records.append(read(kind, item.parent.name))
        except ValueError as exc:
            # Listing can omit a broken record, deletion must prove it is unused.
            if strict:
                raise ValueError('无法确认项目和训练历史的引用，请检查表格记录后再删除。') from exc
    return records


def references(key, strict=False):
    projects = listing('projects', strict)
    historical = {m['project_id'] for m in listing('models', strict) if m['dataset_id'] == key}
    if strict and historical.difference(p['id'] for p in projects):
        raise ValueError('数据集仍被训练历史引用，请检查关联项目。')
    return [{'id': p['id'], 'name': p['name'], 'current': p.get('dataset_id') == key}
            for p in projects if p['dataset_id'] == key or p['id'] in historical]


def datasets():
    return [{**d, 'class_count': 0, 'sample_count': d.get('row_count', 0), 'references': references(d['id'])} for d in listing('datasets')]


def create_dataset(title):
    value = {'id': uuid.uuid4().hex[:12], 'kind': 'tabular', 'name': name(title), 'revision': 0,
             'created_at': now(), 'row_count': 0, 'columns': [], 'versions': []}
    write('datasets', value)
    return value


def clean_table(headers, rows, minimum=2):
    headers = [str(c or '').strip() for c in headers]
    if not minimum <= len(headers) <= MAX_COLS or any(not h or len(h) > 80 for h in headers) or len(set(headers)) != len(headers):
        raise ValueError(f'表头需要 {minimum}–40 个名称不同的列，每列名称不能为空，最长 80 字。')
    result = []
    for line in rows:
        if not any(c is not None and str(c).strip() for c in line):
            continue
        if len(line) != len(headers):
            raise ValueError(f'第 {len(result) + 2} 行的列数与表头不同。')
        row = [None if c is None or str(c).strip() == '' else str(c).strip() for c in line]
        if any(c and len(c) > 300 for c in row):
            raise ValueError('单个单元格最多 300 字，请勿导入文章或长文本。')
        result.append(row)
        if len(result) > MAX_ROWS:
            raise ValueError('每份表格最多 5000 行。')
    if not result:
        raise ValueError('表格没有数据行。第一行应是表头。')
    return {'columns': headers, 'rows': result}


def sheets(content, filename, sheet=''):
    if len(content) > MAX_FILE:
        raise ValueError('表格文件最多 5 MB。')
    suffix = filename.lower().rsplit('.', 1)[-1]
    if suffix == 'csv':
        text = None
        for encoding in ('utf-8-sig', 'gb18030'):
            try:
                text = content.decode(encoding)
                break
            except UnicodeError:
                pass
        if text is None or '\x00' in text:
            raise ValueError('CSV 编码无法读取，请另存为 UTF-8 CSV。')
        try:
            try:
                dialect = csv.Sniffer().sniff(text[:8192], delimiters=',;\t')
            except csv.Error:
                dialect = csv.excel
            reader = csv.reader(io.StringIO(text), dialect)
            header = next(reader)
            return {**clean_table(header, reader, minimum=1), 'sheets': [], 'sheet': ''}
        except (csv.Error, StopIteration):
            raise ValueError('无法读取 CSV，请确认第一行是表头，使用逗号、分号或制表符分列。') from None
    if suffix != 'xlsx':
        raise ValueError('请选择 CSV 或 Excel .xlsx 文件；旧版 .xls 请另存为 .xlsx。')
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            if sum(i.file_size for i in z.infolist()) > 32 * 1024 * 1024:
                raise ValueError('Excel 解压后过大，请缩小表格。')
        from openpyxl import load_workbook
        book = load_workbook(io.BytesIO(content), read_only=True, data_only=True, keep_links=False)
        try:
            selected = sheet or book.sheetnames[0]
            if selected not in book.sheetnames:
                raise ValueError('所选工作表不存在。')
            ws = book[selected]
            if (ws.max_row or 0) > MAX_ROWS + 1 or (ws.max_column or 0) > MAX_COLS:
                raise ValueError('每张表最多 5000 行、40 列，请移除多余的空白格式。')
            rows = ws.iter_rows(values_only=True)
            return {**clean_table(next(rows), rows, minimum=1), 'sheets': book.sheetnames, 'sheet': selected}
        finally:
            book.close()
    except ValueError:
        raise
    except Exception:
        raise ValueError('Excel 无法读取，请去除密码、合并表头，并将公式结果保存为普通数值。') from None


def number(value):
    try:
        result = float(value)
        return result if math.isfinite(result) and abs(result) <= 1e12 else None
    except (ValueError, TypeError):
        return None


def describe(table):
    result = []
    for j, key in enumerate(table['columns']):
        values = [r[j] for r in table['rows'] if r[j] is not None]
        nums = [number(v) for v in values]
        numeric = bool(values) and all(v is not None for v in nums)
        unique = len(set(values))
        result.append({'name': key, 'type': 'number' if numeric else 'category', 'missing': len(table['rows']) - len(values),
                       'unique': unique, 'min': min(nums) if numeric else None, 'max': max(nums) if numeric else None,
                       'warning': '所有值都相同' if unique <= 1 else '像编号或姓名，请谨慎作为输入' if unique == len(values) and (not numeric or re.search('编号|姓名|序号|(^id$)', key, re.I)) else ''})
    return result


def table_data(key, revision=None):
    meta = read('datasets', key)
    rev = meta['revision'] if revision is None else int(revision)
    if rev == 0 and revision is None:
        raise ValueError('这份数据集还没有表格，请先上传或选择课堂示例。')
    # Metadata is the commit point. An interrupted import can leave a newer file.
    if not 1 <= rev <= meta['revision']:
        raise ValueError('找不到这个表格版本。')
    table = read_record(path('datasets', key) / f'v{rev}.json')
    columns, rows = table.get('columns'), table.get('rows')
    if (not isinstance(columns, list) or not columns or not all(isinstance(c, str) for c in columns)
            or not isinstance(rows, list) or not rows
            or any(not isinstance(r, list) or len(r) != len(columns) for r in rows)
            or any(v is not None and not isinstance(v, str) for r in rows for v in r)):
        raise ValueError('表格数据不完整，请检查版本文件。')
    return table


def save_table(key, table, filename='表格'):
    with LOCK:
        meta = read('datasets', key)
        revision = meta['revision'] + 1
        payload = clean_table(table['columns'], table['rows'])
        meta.update(revision=revision, row_count=len(payload['rows']), columns=payload['columns'], updated_at=now(), filename=filename[:120])
        meta['versions'].append({'revision': revision, 'row_count': meta['row_count'], 'created_at': now()})
        target = path('datasets', key) / f'v{revision}.json'
        atomic_json(target, payload)
        try:
            write('datasets', meta)
        except Exception:
            target.unlink(missing_ok=True)
            raise
        return dataset_detail(key)


def dataset_detail(key, revision=None):
    meta = read('datasets', key)
    rev = meta['revision'] if revision is None else revision
    if not rev and revision is None:
        table = {'columns': [], 'rows': []}
    else:
        table = table_data(key, rev)
    return {'dataset': {**meta, 'revision': rev, 'columns': table['columns'], 'row_count': len(table['rows'])}, 'classes': [],
            'table': {**table, 'rows': table['rows'][:100], 'total': len(table['rows']), 'fields': describe(table)},
            'read_only': revision is not None, 'references': references(key), 'versions': meta['versions']}


def rename(kind, key, title):
    with LOCK:
        meta = read(kind, key)
        meta.update(name=name(title), updated_at=now())
        write(kind, meta)
        return meta


def remove(kind, key):
    with LOCK:
        read(kind, key)
        if kind == 'datasets' and references(key, strict=True):
            raise ValueError('数据集仍被项目或训练历史引用，请先删除关联项目。')
        targets = [path(kind, key)]
        if kind == 'projects':
            targets += [path('models', m['id']) for m in models(key, strict=True)]
        for target in targets:
            resolved = target.resolve()
            if resolved.parent != (root() / ('models' if target.parent.name == 'models' else kind)).resolve() or target.is_symlink():
                raise ValueError('记录路径无效。')
            shutil.rmtree(resolved)
        return {'deleted': key, 'dataset_preserved': kind == 'projects'}


def create_project(dataset_id, title):
    read('datasets', dataset_id)
    project = {'id': uuid.uuid4().hex[:12], 'kind': 'tabular', 'dataset_id': dataset_id, 'name': name(title), 'created_at': now()}
    write('projects', project)
    return project_detail(project['id'])


def models(project_id, strict=False):
    return sorted([m for m in listing('models', strict) if m['project_id'] == project_id], key=lambda m: m['created_at'], reverse=True)


def public_model(m):
    return {**{k: v for k, v in m.items() if k not in {'preprocessor', 'indices', 'labels_internal', 'share_token'}},
            'input_fields': [{k:v for k,v in f.items() if k in {'name','type','categories'}} for f in m['preprocessor']]}


def project_detail(key):
    p = read('projects', key)
    d = read('datasets', p['dataset_id'])
    history = [public_model(m) for m in models(key)]
    latest = next((m for m in history if m['id'] == p.get('latest_model_id')), history[0] if history else None)
    return {'dataset': {**p, 'revision': d['revision'], 'dataset_name': d['name'], 'sample_count': d['row_count'], 'training_count': len(history)},
            'source': d, 'classes': [], 'history': history, 'latest_model': latest,
            'model_current': bool(latest and latest['dataset_id'] == d['id'] and latest['revision'] == d['revision'])}


def projects():
    result = []
    for project in listing('projects'):
        try:
            detail = project_detail(project['id'])
        except ValueError:
            continue  # Missing or damaged source dataset.
        result.append({**detail['dataset'], 'latest_model': detail['latest_model'], 'model_current': detail['model_current']})
    return result


def example(task):
    rng = np.random.default_rng(20261112)
    if task == 'classification':
        rows = []
        for label, weight, diameter in [('苹果', 170, 7.5), ('橙子', 135, 6.3), ('梨', 210, 8.2)]:
            for i in range(60):
                rows.append([f'{weight + rng.normal(0, 18):.1f}', f'{diameter + rng.normal(0, .45):.2f}',
                             None if i % 19 == 0 else ('青' if label == '梨' else rng.choice(['红', '黄']) if label == '苹果' else '橙'), label])
        rng.shuffle(rows)
        return {'columns': ['重量（克）', '直径（厘米）', '表皮颜色', '水果类别'], 'rows': rows}
    if task != 'regression':
        raise ValueError('请选择分类或数值预测示例。')
    rows = []
    for i in range(180):
        devices, hours = int(rng.integers(2, 30)), float(rng.uniform(1, 9))
        rows.append([str(devices), f'{hours:.1f}', f'{2 + .38 * devices + 1.4 * hours + rng.normal(0, .7):.2f}'])
    return {'columns': ['设备数量（台）', '使用时长（小时）', '用电量（千瓦时）'], 'rows': rows}


def prepare(table, config):
    from sklearn.model_selection import train_test_split
    task, target, features = config.get('task'), config.get('target'), config.get('features')
    if task not in {'classification', 'regression'} or target not in table['columns']:
        raise ValueError('请确认任务类型，并选择想预测的一列。')
    if not isinstance(features, list) or not 1 <= len(features) <= 15 or len(set(features)) != len(features) or any(f not in table['columns'] or f == target for f in features):
        raise ValueError('请选择 1–15 个输入列，输入不能包含预测目标。')
    ti = table['columns'].index(target)
    rows, seen, missing, duplicates = [], set(), 0, 0
    for row in table['rows']:
        if row[ti] is None:
            missing += 1
            continue
        # Identity columns must not disguise duplicate observations. This rule
        # depends on the frozen table, never on the chosen feature subset.
        stamp = tuple(value for key, value in zip(table['columns'], row)
                      if key == target or not re.search('编号|姓名|序号|(^id$)', key, re.I))
        if stamp in seen:
            duplicates += 1
            continue
        seen.add(stamp)
        rows.append(row)
    if len(rows) < 30:
        raise ValueError('去除目标缺失行和完全重复行后，至少需要 30 行数据。')
    y = [r[ti] for r in rows]
    if task == 'regression':
        y = [number(v) for v in y]
        if any(v is None for v in y):
            raise ValueError('数值预测的目标列必须都是有限数值；编号或类别应选择分类任务。')
        if len(set(y)) < 2:
            raise ValueError('目标数值始终相同，无法学习预测规律。')
        labels = []
    else:
        from collections import Counter
        counts = Counter(y)
        if not 2 <= len(counts) <= 12 or min(counts.values()) < 5:
            raise ValueError('分类需要 2–12 个类别，每类至少 5 行。建议每类 20 行以上。')
        labels = sorted(counts)
        y = [labels.index(v) for v in y]
    indices = np.arange(len(rows))
    try:
        trainval, test = train_test_split(indices, test_size=.2, random_state=42, stratify=y if labels else None)
        train, val = train_test_split(trainval, test_size=.25, random_state=42, stratify=np.asarray(y)[trainval] if labels else None)
    except ValueError:
        raise ValueError('各类别数量不足以同时划分训练、验证与测试数据，请增加样本。') from None
    return rows, np.asarray(y), labels, {'train': train.tolist(), 'validation': val.tolist(), 'test': test.tolist()}, {'missing_target': missing, 'duplicates': duplicates}


def preprocessing(table, rows, train, features, overrides, scale):
    if not isinstance(overrides, dict) or any(v not in {'number', 'category'} for v in overrides.values()):
        raise ValueError('列类型无效。')
    learned = []
    fields = {f['name']: f for f in describe(table)}
    for key in features:
        index = table['columns'].index(key)
        typ = overrides.get(key, fields[key]['type'])
        values = [rows[i][index] for i in train]
        if typ == 'number':
            valid = [number(v) for v in values if v is not None]
            if not valid or any(v is None for v in valid):
                raise ValueError(f'“{key}”不能按数值处理，请检查内容或改为类别。')
            median = float(np.median(valid))
            filled = np.asarray([median if v is None else number(v) for v in values])
            mean, std = float(filled.mean()), float(filled.std())
            learned.append({'name': key, 'type': typ, 'median': median, 'mean': mean if scale else 0.,
                            'std': std if scale and std > 1e-10 else 1., 'min': min(valid), 'max': max(valid)})
        else:
            cats = sorted({v for v in values if v is not None})
            if len(cats) > 50:
                raise ValueError(f'“{key}”类别超过 50 个，可能是编号或自由文本，请去掉这条线索。')
            learned.append({'name': key, 'type': typ, 'categories': cats})
    if sum(1 if f['type'] == 'number' else len(f['categories']) + 1 for f in learned) > 400:
        raise ValueError('编码后的输入超过 400 项，请减少类别或输入列。')
    return learned


def transform(records, learned, strict=True):
    output, warnings = [], set()
    for row in records:
        vector = []
        for f in learned:
            key = f['name']
            if key not in row:
                raise ValueError(f'缺少输入列“{key}”，请使用相同列名与单位。')
            value = row[key]
            value = None if value is None or str(value).strip() == '' else str(value).strip()
            if f['type'] == 'number':
                n = f['median'] if value is None else number(value)
                if n is None:
                    raise ValueError(f'“{key}”需要数值，不能填写“{value}”。')
                if value is None:
                    warnings.add(f'“{key}”的空值使用训练中位数 {f["median"]:.4g} 填补。')
                elif n < f['min'] or n > f['max']:
                    warnings.add(f'“{key}”有数值超出训练范围，请确认单位；预测可能不可靠。')
                vector.append((n - f['mean']) / f['std'])
            else:
                cats = f['categories']
                vector.extend([float(value == c) for c in cats] + [float(value not in cats)])
                if value not in cats:
                    warnings.add(f'“{key}”含空值或训练时未见类别，按未知类别处理。')
        output.append(vector)
    result = np.asarray(output, dtype=np.float32)
    if not np.isfinite(result).all():
        raise ValueError('处理后的数值过大，请检查单位与异常数据。')
    return result, sorted(warnings)


def metrics(y, predicted, task, labels):
    from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, mean_absolute_error, mean_squared_error, r2_score
    if task == 'classification':
        return {'accuracy': float(accuracy_score(y, predicted)), 'macro_f1': float(f1_score(y, predicted, labels=list(range(len(labels))), average='macro', zero_division=0)),
                'confusion': confusion_matrix(y, predicted, labels=list(range(len(labels)))).tolist(), 'labels': labels, 'count': len(y)}
    return {'mae': float(mean_absolute_error(y, predicted)), 'mse': float(mean_squared_error(y, predicted)),
            'r2': float(r2_score(y, predicted)) if len(y) > 1 and np.var(y) > 0 else None, 'count': len(y)}


def train(project_id, config):
    from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor
    from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
    from sklearn.linear_model import LogisticRegression, LinearRegression
    p = read('projects', project_id)
    d = read('datasets', config.get('dataset_id', p['dataset_id']))
    revision = int(config.get('revision', d['revision']))
    table = table_data(d['id'], revision)
    rows, y, labels, indices, dropped = prepare(table, config)
    task, algo = config['task'], config.get('algorithm', 'tree' if labels else 'linear')
    if algo not in {'tree', 'forest', 'linear'}:
        raise ValueError('请选择有效的模型。')
    try:
        depth, leaf, trees = int(config.get('depth', 4)), int(config.get('leaf', 1)), int(config.get('trees', 30))
        c = float(config.get('C', 1))
        if not 1 <= depth <= 12 or not 1 <= leaf <= 30 or not 5 <= trees <= 80 or not .01 <= c <= 100:
            raise ValueError()
    except (ValueError, TypeError, OverflowError):
        raise ValueError('参数范围：深度 1–12，叶子样本 1–30，树数量 5–80，C 为 0.01–100。') from None
    learned = preprocessing(table, rows, indices['train'], config['features'], config.get('types', {}), algo == 'linear')
    records = [dict(zip(table['columns'], row)) for row in rows]
    x, _ = transform(records, learned)
    ix = indices['train']
    constructors = {'tree': DecisionTreeClassifier if labels else DecisionTreeRegressor, 'forest': RandomForestClassifier if labels else RandomForestRegressor}
    if algo == 'linear':
        estimator = LogisticRegression(C=c, max_iter=1500, random_state=42) if labels else LinearRegression()
    else:
        options = dict(max_depth=depth, min_samples_leaf=leaf, random_state=42)
        if algo == 'forest':
            options.update(n_estimators=trees, n_jobs=2)
        estimator = constructors[algo](**options)
    estimator.fit(x[ix], y[ix])
    onnx = export_estimator(estimator, x[:1], len(labels))
    # Metrics and plots use the exact exported runtime used by future predictions.
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    exported = ort.InferenceSession(onnx.SerializeToString(), sess_options=options, providers=['CPUExecutionProvider'])
    train_prediction = np.asarray(exported.run(None, {'X': x[ix]})[0]).reshape(-1)
    model_id = uuid.uuid4().hex[:12]
    model = {'id': model_id, 'kind': 'tabular', 'project_id': project_id, 'dataset_id': d['id'], 'revision': revision,
             'dataset_name': d['name'], 'created_at': now(), 'task': task, 'algorithm': algo, 'target': config['target'],
             'features': config['features'], 'settings': {'depth': depth, 'leaf': leaf, 'trees': trees, 'C': c, 'types': config.get('types', {})},
             'preprocessor': learned, 'indices': indices, 'labels': labels, 'dropped': dropped,
             'split_counts': {k: len(v) for k, v in indices.items()}, 'training_metrics': metrics(y[ix], train_prediction, task, labels)}
    model['training_metrics']['examples'] = [{'actual': labels[int(y[i])] if labels else float(y[i]),
                                            'predicted': labels[int(train_prediction[j])] if labels else float(train_prediction[j]),
                                            'inputs': {f:records[i][f] for f in config['features']}} for j,i in enumerate(ix[:150])]
    if not labels and len(learned) <= 2 and all(f['type']=='number' for f in learned):
        from itertools import product
        axes = [np.linspace(f['min'], f['max'], 41 if len(learned)==1 else 13).tolist() for f in learned]
        points = list(product(*axes))
        grid_x, _ = transform([dict(zip(config['features'], point)) for point in points], learned)
        model['fit'] = {'axes': axes, 'features': config['features'], 'predictions': np.asarray(exported.run(None, {'X': grid_x})[0]).reshape(-1).tolist()}
    # Same frozen table, target and task always share the same split, even when features change.
    model['experiment'] = hashlib.sha256(json.dumps([d['id'], revision, task, config['target']], ensure_ascii=False).encode()).hexdigest()[:16]
    folder = path('models', model_id)
    with LOCK:
        folder.mkdir(parents=True)
        try:
            (folder / 'model.onnx').write_bytes(onnx.SerializeToString())
            write('models', model)
            p.update(dataset_id=d['id'], latest_model_id=model_id, updated_at=now(), config={**config, 'revision': revision})
            write('projects', p)
        except Exception:
            for f in folder.iterdir():
                f.unlink()
            folder.rmdir()
            raise
    return public_model(model)


def export_estimator(estimator, sample, class_count):
    """Encode trees with native Python attributes, avoiding protobuf bool/int ambiguity."""
    if not hasattr(estimator, 'tree_') and not hasattr(estimator, 'estimators_'):
        from skl2onnx import to_onnx
        return to_onnx(estimator, sample, target_opset=17, options={id(estimator): {'zipmap': False}} if class_count else None)
    from onnx import TensorProto, helper
    trees = estimator.estimators_ if hasattr(estimator, 'estimators_') else [estimator]
    attrs = {k: [] for k in ['nodes_treeids', 'nodes_nodeids', 'nodes_featureids', 'nodes_modes', 'nodes_values',
                             'nodes_truenodeids', 'nodes_falsenodeids', 'nodes_missing_value_tracks_true',
                             'target_treeids', 'target_nodeids', 'target_ids', 'target_weights']}
    for tree_id, item in enumerate(trees):
        tree = item.tree_
        for i in range(tree.node_count):
            leaf = tree.children_left[i] < 0
            values = [tree_id, i, 0 if leaf else int(tree.feature[i]), 'LEAF' if leaf else 'BRANCH_LEQ',
                      0. if leaf else float(tree.threshold[i]), 0 if leaf else int(tree.children_left[i]),
                      0 if leaf else int(tree.children_right[i]), 0]
            for key, value in zip(list(attrs)[:8], values):
                attrs[key].append(value)
            if leaf:
                targets = tree.value[i].reshape(-1)
                if class_count:
                    targets = targets / targets.sum()
                for j, value in enumerate(targets):
                    attrs['target_treeids'].append(tree_id)
                    attrs['target_nodeids'].append(i)
                    attrs['target_ids'].append(j)
                    attrs['target_weights'].append(float(value) / len(trees))
    output = 'probabilities' if class_count else 'prediction'
    nodes = [helper.make_node('TreeEnsembleRegressor', ['X'], [output], domain='ai.onnx.ml', n_targets=class_count or 1, **attrs)]
    outputs = [helper.make_tensor_value_info(output, TensorProto.FLOAT, [None, class_count or 1])]
    if class_count:
        nodes.append(helper.make_node('ArgMax', [output], ['label'], axis=1, keepdims=0))
        outputs.insert(0, helper.make_tensor_value_info('label', TensorProto.INT64, [None]))
    graph = helper.make_graph(nodes, 'table-model', [helper.make_tensor_value_info('X', TensorProto.FLOAT, [None, sample.shape[1]])], outputs)
    result = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 17), helper.make_opsetid('ai.onnx.ml', 3)])
    result.ir_version = 9
    return result


def infer(model, records):
    import onnxruntime as ort
    x, warnings = transform(records, model['preprocessor'])
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(path('models', model['id']) / 'model.onnx'), sess_options=options, providers=['CPUExecutionProvider'])
    out = session.run(None, {'X': x})
    if not np.isfinite(np.asarray(out[0])).all():
        raise ValueError('预测结果超出数值范围，请检查输入单位或异常数据。')
    return np.asarray(out[0]).reshape(-1), np.asarray(out[1]) if len(out) > 1 else None, warnings


def evaluate(model_id, stage):
    if stage not in {'validation', 'test'}:
        raise ValueError('请选择验证或独立测试。')
    with LOCK:
        m = read('models', model_id)
        p = read('projects', m['project_id'])
        if stage == 'test':
            if not m.get('validation_metrics'):
                raise ValueError('请先检查验证数据，再选定方案参加独立测试。')
            chosen = p.get('tested_experiments', {}).get(m['experiment'])
            if chosen and chosen != model_id:
                raise ValueError('这份独立试卷已经用于验收选定模型，请用验证数据比较方案。')
        table = table_data(m['dataset_id'], m['revision'])
        rows, y, _, _, _ = prepare(table, {**m, 'features': m['features']})
        ix = m['indices'][stage]
        records = [dict(zip(table['columns'], rows[i])) for i in ix]
        prediction, _, _ = infer(m, records)
        result = metrics(y[ix], prediction, m['task'], m['labels'])
        result['examples'] = [{'actual': m['labels'][int(y[i])] if m['labels'] else float(y[i]),
                               'predicted': m['labels'][int(prediction[j])] if m['labels'] else float(prediction[j]),
                               'inputs': {f:records[j][f] for f in m['features']}} for j, i in enumerate(ix[:150])]
        m[stage + '_metrics'] = result
        if stage == 'test':
            p.setdefault('tested_experiments', {})[m['experiment']] = model_id
            write('projects', p)
        write('models', m)
        return public_model(m)


def predict(model_id, records):
    if not isinstance(records, list) or not 1 <= len(records) <= MAX_ROWS or any(not isinstance(r, dict) for r in records):
        raise ValueError('请输入 1–5000 行新数据。')
    m = read('models', model_id)
    prediction, probabilities, warnings = infer(m, records)
    results = []
    for i, value in enumerate(prediction):
        row = {'value': m['labels'][int(value)] if m['labels'] else float(value)}
        if probabilities is not None:
            row['probabilities'] = [{'label': label, 'value': float(probabilities[i][j])} for j, label in enumerate(m['labels'])]
        results.append(row)
    return {'results': results, 'warnings': warnings, 'target': m['target']}


def csv_bytes(columns, rows):
    out = io.StringIO(newline='')
    writer = csv.writer(out)
    def safe(v):
        text = '' if v is None else str(v)
        return "'" + text if text.lstrip().startswith(('=', '+', '-', '@')) and number(text) is None else text
    writer.writerow([safe(v) for v in columns])
    writer.writerows([[safe(v) for v in row] for row in rows])
    return out.getvalue().encode('utf-8-sig')


def export(model_id):
    m = read('models', model_id)
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('model.onnx', (path('models', model_id) / 'model.onnx').read_bytes())
        z.writestr('preprocessing.json', json.dumps({'features': m['preprocessor'], 'labels': m['labels'], 'target': m['target'], 'task': m['task']}, ensure_ascii=False, indent=2))
        info = public_model(m)
        for key in ('training_metrics','validation_metrics','test_metrics'):
            if key in info:
                info[key] = {k:v for k,v in info[key].items() if k != 'examples'}
        z.writestr('model-info.json', json.dumps(info, ensure_ascii=False, indent=2))
        z.writestr('使用说明.txt', '模型为 ONNX，输入 X 是 float32 的二维特征数组。必须先按照 preprocessing.json 填补空值、缩放数值并按保存的类别顺序独热编码；每个类别列最后一项为未知类别。分类输出为类别序号和各类别估计概率。字段名称和单位须与训练一致。\n此包不包含原始训练表格。Python 调用示例见 predict.py。')
        z.writestr('predict.py', '''import json, numpy as np, onnxruntime as ort
from pathlib import Path
ROOT=Path(__file__).resolve().parent
schema=json.loads((ROOT/'preprocessing.json').read_text(encoding='utf-8'))
def predict(rows):
    x=[]
    for row in rows:
        v=[]
        for f in schema['features']:
            value=row[f['name']]
            value=None if value is None or str(value).strip()=='' else str(value).strip()
            if f['type']=='number':
                n=f['median'] if value is None else float(value)
                v.append((n-f['mean'])/f['std'])
            else:
                cats=f['categories'];v.extend([float(value==c) for c in cats]+[float(value not in cats)])
        x.append(v)
    options=ort.SessionOptions();options.intra_op_num_threads=2
    out=ort.InferenceSession(str(ROOT/'model.onnx'),sess_options=options,providers=['CPUExecutionProvider']).run(None,{'X':np.asarray(x,dtype=np.float32)})
    return [schema['labels'][int(v)] for v in out[0].reshape(-1)] if schema['labels'] else out[0].reshape(-1).tolist()
''')
    return output.getvalue()
