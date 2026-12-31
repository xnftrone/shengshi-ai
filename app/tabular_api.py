"""Routes for table import, real model training, and staged evaluation."""
import json
import uuid
from urllib.parse import quote
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from .backend_tasks import run_in_threadpool
from . import tabular as t


class Options(BaseModel):
    config: dict = {}


class Rows(BaseModel):
    rows: list[dict]


def routes(inference_lock):
    router = APIRouter(prefix='/api/tabular')

    async def call(fn, *args):
        if inference_lock.locked():
            raise HTTPException(429, '本机正在训练或处理其他体验，请稍后再试。')
        async with inference_lock:
            try:
                return await run_in_threadpool(fn, *args)
            except (ValueError, TypeError, KeyError, OverflowError) as exc:
                raise HTTPException(400, str(exc) if isinstance(exc, ValueError) else '输入内容不完整，请检查选项。') from None

    async def uploaded(file, sheet):
        try:
            data = await file.read(t.MAX_FILE + 1)
            return await call(t.sheets, data, file.filename or '', sheet)
        finally:
            await file.close()

    @router.post('/preview')
    async def preview(file: UploadFile = File(...), sheet: str = Form('')):
        table = await uploaded(file, sheet)
        return {**table, 'rows': table['rows'][:100], 'total': len(table['rows']), 'fields': t.describe(table)}

    @router.post('/datasets/{key}/upload')
    async def upload(key: str, file: UploadFile = File(...), sheet: str = Form('')):
        filename = file.filename or '表格'
        table = await uploaded(file, sheet)
        return await call(t.save_table, key, table, filename)

    @router.post('/datasets/{key}/example')
    async def example(key: str, task: str = Form(...)):
        try:
            table = t.example(task)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from None
        return await call(t.save_table, key, table, '课堂示例（模拟数据）')

    @router.get('/datasets/{key}/download')
    async def download(key: str, revision: int | None = None):
        table = await call(t.table_data, key, revision)
        return Response(t.csv_bytes(table['columns'], table['rows']), media_type='text/csv', headers={'Content-Disposition': 'attachment; filename="table.csv"'})

    @router.patch('/projects/{key}')
    async def save(key: str, body: Options):
        def save_draft():
            p = t.read('projects', key)
            d = t.read('datasets', body.config.get('dataset_id', p['dataset_id']))
            revision = int(body.config.get('revision', d['revision']))
            if revision:
                t.table_data(d['id'], revision)
            p.update(config=body.config, dataset_id=d['id'], updated_at=t.now())
            t.write('projects', p)
            return t.project_detail(key)
        return await call(save_draft)

    @router.post('/projects/{key}/prepare')
    async def prepare(key: str, body: Options):
        def work():
            p = t.read('projects', key)
            c = body.config
            d = t.read('datasets', c.get('dataset_id', p['dataset_id']))
            table = t.table_data(d['id'], c.get('revision', d['revision']))
            rows, _, _, indices, dropped = t.prepare(table, c)
            learned = t.preprocessing(table, rows, indices['train'], c['features'], c.get('types', {}), c.get('algorithm') == 'linear')
            records = [dict(zip(table['columns'], rows[i])) for i in indices['train'][:3]]
            x, _ = t.transform(records, learned)
            return {'fields': learned, 'examples': [{'before': {f: r[f] for f in c['features']}, 'after': v.tolist()} for r, v in zip(records, x)],
                    'split_counts': {k: len(v) for k, v in indices.items()}, 'dropped': dropped}
        return await call(work)

    @router.post('/projects/{key}/train')
    async def train(key: str, body: Options):
        return await call(t.train, key, body.config)

    @router.get('/models/{key}')
    async def model(key: str):
        return await call(lambda: t.public_model(t.read('models', key)))

    @router.post('/models/{key}/evaluate/{stage}')
    async def evaluate(key: str, stage: str):
        return await call(t.evaluate, key, stage)

    @router.post('/models/{key}/predict')
    async def predict(key: str, body: Rows):
        return await call(t.predict, key, body.rows)

    @router.post('/models/{key}/batch')
    async def batch(key: str, file: UploadFile = File(...), sheet: str = Form('')):
        table = await uploaded(file, sheet)
        result = await call(t.predict, key, [dict(zip(table['columns'], r)) for r in table['rows']])
        return Response(t.csv_bytes([*table['columns'], '预测结果'], [[*r, v['value']] for r, v in zip(table['rows'], result['results'])]),
                        media_type='text/csv', headers={'Content-Disposition': 'attachment; filename="predictions.csv"',
                                                       'X-Table-Warning-Count': str(len(result['warnings'])),
                                                       'X-Table-Warnings': quote(json.dumps(result['warnings'],ensure_ascii=False))})

    @router.get('/models/{key}/export')
    async def export(key: str):
        return Response(await call(t.export, key), media_type='application/zip', headers={'Content-Disposition': 'attachment; filename="table-model.zip"'})

    @router.post('/models/{key}/deploy')
    async def deploy(key: str):
        def save_share():
            m = t.read('models', key)
            m.setdefault('share_token', uuid.uuid4().hex)
            t.write('models', m)
            return {'path': '/static/tabular-share.html#' + m['share_token']}
        return await call(save_share)

    def shared(token):
        if len(token) != 32:
            raise ValueError('分享链接无效或已删除。')
        m = next((m for m in t.listing('models') if m.get('share_token') == token), None)
        if not m:
            raise ValueError('分享链接无效或已删除。')
        return m

    @router.get('/share/{token}')
    async def share_info(token: str):
        def work():
            m = shared(token)
            return {'name': t.read('projects', m['project_id'])['name'], 'task': m['task'], 'target': m['target'],
                    'fields': [{k: v for k, v in f.items() if k in {'name', 'type', 'categories'}} for f in m['preprocessor']]}
        return await call(work)

    @router.post('/share/{token}')
    async def share_predict(token: str, body: Rows):
        return await call(lambda: t.predict(shared(token)['id'], body.rows))

    return router
