import asyncio
import io
import logging
import json
import warnings
from pathlib import Path

from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool
from starlette.formparsers import MultiPartParser
from starlette.responses import JSONResponse

from .catalog import ROOT, TASKS, catalog
from .inference import Engine
from .labs import chat, ocr, palette, poetry, qr, summarize, translate
from .llm import CourseServiceBusy, status as llm_status
from .workshop import (add_sample, create_dataset, dataset_samples, deploy, evaluate,
                       get_model, list_datasets, remove_sample, sample_path, shared_model,
                       train_dataset, update_class, project_detail, rename_project, delete_project)
from .workshop_export import export_onnx, export_bundle
from . import dataset_library as library
from . import tabular
from . import course_data
from . import course_three

app = FastAPI(title='省实 AI · AI体验与训练工作坊', version='1.86.43', docs_url='/api/docs', redoc_url=None)
engine = Engine()
# One inference at a time keeps memory and CPU usage predictable on classroom PCs.
inference_lock = asyncio.Lock()
INFERENCE_BUSY = '本机正在处理另一项任务，请稍后重试。'
voice_lock = asyncio.Lock()
assistant_lock = asyncio.Lock()
training_tasks = set()
MAX_BYTES = 12 * 1024 * 1024
MAX_REQUEST_BYTES = MAX_BYTES + 64 * 1024
# Keep accepted uploads in memory rather than spooling user images to disk.
MultiPartParser.spool_max_size = MAX_REQUEST_BYTES
Image.MAX_IMAGE_PIXELS = 24_000_000

class UploadLimitMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or (scope.get('path') not in {'/api/infer', '/api/surf/track', '/api/meme/track', '/api/lab', '/api/semantic/compare'} and not scope.get('path', '').startswith(('/api/workshop/', '/api/datasets', '/api/courses/', '/api/speaker/', '/api/image-search/', '/api/tabular/'))):
            return await self.app(scope, receive, send)
        short_text = scope.get('path') in {'/api/semantic/compare', '/api/courses/notice/extract'}
        lesson_ten = scope.get('path') == '/api/courses/lesson-ten/generate'
        limit = 12 * 1024 if short_text or lesson_ten else MAX_REQUEST_BYTES
        too_large = '创作要求过长，请缩短后重试。' if lesson_ten else ('句子内容过长，请缩短后重试。' if short_text else ('表格请求内容过大，请缩小后重试。单个文件最多 5 MB。' if scope.get('path','').startswith('/api/tabular/') else '图片超过 12 MB，请压缩后重试。'))
        headers = dict(scope['headers'])
        try:
            if int(headers.get(b'content-length', b'0')) > limit:
                return await JSONResponse({'detail': too_large}, status_code=413)(scope, receive, send)
        except ValueError:
            return await JSONResponse({'detail': '请求长度无效。'}, status_code=400)(scope, receive, send)
        chunks, size = [], 0
        while True:
            event = await receive()
            if event['type'] == 'http.disconnect':
                return
            size += len(event.get('body', b''))
            if size > limit:
                return await JSONResponse({'detail': too_large}, status_code=413)(scope, receive, send)
            chunks.append(event.get('body', b''))
            if not event.get('more_body', False):
                break
        body = b''.join(chunks)
        delivered = False

        async def limited_receive():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {'type': 'http.request', 'body': body, 'more_body': False}
            return await receive()
        return await self.app(scope, limited_receive, send)

class PageUpdateMiddleware:
    """Revalidate page code after releases, including conditional 304 responses."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get('path', '')
        page_code = path == '/' or (path.startswith('/static/') and path.endswith(('.html', '.js', '.css')))
        if scope['type'] != 'http' or not page_code:
            return await self.app(scope, receive, send)

        async def updated_send(message):
            if message['type'] == 'http.response.start':
                headers = [(k, v) for k, v in message.get('headers', []) if k.lower() != b'cache-control']
                headers.append((b'cache-control', b'no-cache, max-age=0, must-revalidate'))
                message = {**message, 'headers': headers}
            await send(message)
        return await self.app(scope, receive, updated_send)


app.add_middleware(UploadLimitMiddleware)
app.add_middleware(PageUpdateMiddleware)

@app.get('/api/health')
def health():
    models = catalog()
    return {'status': 'ok', 'version': '1.86.43', 'device': 'CPU', 'offline': True, 'tasks': models, 'threads': engine.threads,
            'loaded_models': list(engine.sessions), 'language_model': llm_status(), 'ready_count': sum(t['ready'] for t in models)}

@app.get('/api/tasks')
def tasks():
    return catalog()


def speaker_token(authorization):
    if not authorization or not authorization.startswith('Bearer ') or len(authorization)>100:
        raise HTTPException(401,'请先开启声纹体验。')
    return authorization[7:]


@app.post('/api/speaker/session')
def speaker_session():
    from . import speaker
    try:return speaker.create_session()
    except ValueError as exc:raise HTTPException(429,str(exc))


@app.get('/api/speaker/profiles')
def speaker_profiles(authorization: str = Header('')):
    from . import speaker
    try:return speaker.profiles(speaker_token(authorization))
    except PermissionError as exc:raise HTTPException(401,str(exc))


@app.delete('/api/speaker/profiles/{profile_id}')
def speaker_remove(profile_id: str, authorization: str = Header('')):
    from . import speaker
    try:return speaker.remove(speaker_token(authorization),profile_id)
    except PermissionError as exc:raise HTTPException(401,str(exc))
    except ValueError as exc:raise HTTPException(404,str(exc))


async def speaker_audio(action,token,sample,**kwargs):
    from . import speaker
    try:
        # Authenticate before reading or processing the expensive audio.
        await run_in_threadpool(speaker.profiles,token)
        content=await sample.read(2*1024*1024+1)
        if len(content)>2*1024*1024:raise HTTPException(413,'录音超过 2 MB，请使用 2–10 秒的讲话片段。')
        if inference_lock.locked():raise HTTPException(429,'正在处理另一项训练或体验，请稍后再试。')
        async with inference_lock:
            return await run_in_threadpool(action,token,content=content,**kwargs)
    except PermissionError as exc:raise HTTPException(401,str(exc))
    except HTTPException:
        raise
    except ValueError as exc:raise HTTPException(400,str(exc))
    except FileNotFoundError:raise HTTPException(503,'声纹模型文件缺失，请完整复制最新便携版。')
    except Exception:
        logging.exception('Speaker recognition failed')
        raise HTTPException(500,'声纹处理未完成，请重新录制，或查看网站启动窗口。')
    finally:await sample.close()


@app.post('/api/speaker/enroll')
async def speaker_enroll(name: str = Form(...), profile_id: str = Form(''), sample: UploadFile = File(...), authorization: str = Header('')):
    from . import speaker
    return await speaker_audio(speaker.enroll,speaker_token(authorization),sample,name=name,profile_id=profile_id)


@app.post('/api/speaker/compare')
async def speaker_compare(profile_id: str = Form(...), threshold: float = Form(.5), sample: UploadFile = File(...), authorization: str = Header('')):
    from . import speaker
    return await speaker_audio(speaker.compare,speaker_token(authorization),sample,profile_id=profile_id,threshold=threshold)

@app.get('/api/workshop/datasets')
def workshop_datasets():
    return sorted(list_datasets() + tabular.projects(), key=lambda p:p.get('updated_at',p.get('created_at','')), reverse=True)

@app.post('/api/workshop/datasets')
async def workshop_create(name: str = Form(...), kind: str = Form('image'), source_dataset_id: str = Form('')):
    async with inference_lock:
        try:
            if kind == 'tabular':
                source = source_dataset_id or tabular.create_dataset(name)['id']
                return tabular.create_project(source, name)['dataset']
            if source_dataset_id:
                if library.source(source_dataset_id)['kind'] != kind:
                    raise ValueError('请选择与训练项目类型一致的数据集。')
                return library.create_project(source_dataset_id, name)['dataset']
            return create_dataset(name, kind)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.get('/api/datasets')
def dataset_library_list():
    return sorted(library.list_library() + tabular.datasets(), key=lambda d:d.get('updated_at',d.get('created_at','')), reverse=True)


@app.post('/api/datasets')
async def dataset_library_create(name: str = Form(...), kind: str = Form('image')):
    async with inference_lock:
        try: return tabular.create_dataset(name) if kind == 'tabular' else create_dataset(name, kind, library_only=True)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.post('/api/courses/lesson-two/datasets')
async def course_dataset(name: str = Form(...), first: str = Form(...), second: str = Form(...), task: str = Form(...), rule: str = Form(...)):
    async with inference_lock:
        try: return course_data.create(name, first, second, task, rule)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.get('/api/datasets/{dataset_id}/lesson-two')
def course_dataset_detail(dataset_id: str):
    try: return course_data.detail(dataset_id)
    except ValueError as exc: raise HTTPException(404, str(exc))


@app.put('/api/datasets/{dataset_id}/lesson-two')
async def course_dataset_notes(dataset_id: str, payload: dict):
    async with inference_lock:
        try: return course_data.save_notes(dataset_id, payload)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.get('/api/datasets/{dataset_id}/image-audit')
async def course_dataset_audit(dataset_id: str):
    async with inference_lock:
        try: return await run_in_threadpool(course_data.audit, dataset_id)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.patch('/api/datasets/{dataset_id}/samples/{sample_id}')
async def library_sample_move(dataset_id: str, sample_id: str, label: str = Form(...)):
    async with inference_lock:
        try: return course_data.move_sample(dataset_id, sample_id, label)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.get('/api/datasets/{dataset_id}')
def dataset_library_detail(dataset_id: str):
    try: return tabular.dataset_detail(dataset_id) if tabular.exists('datasets',dataset_id) else library.detail(dataset_id)
    except ValueError as exc: raise HTTPException(404, str(exc))


@app.patch('/api/datasets/{dataset_id}')
async def dataset_library_rename(dataset_id: str, name: str = Form(...)):
    async with inference_lock:
        try: return tabular.rename('datasets',dataset_id,name) if tabular.exists('datasets',dataset_id) else library.rename(dataset_id, name)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.delete('/api/datasets/{dataset_id}')
async def dataset_library_remove(dataset_id: str):
    async with inference_lock:
        try: return tabular.remove('datasets',dataset_id) if tabular.exists('datasets',dataset_id) else library.remove(dataset_id)
        except ValueError as exc: raise HTTPException(409, str(exc))


@app.post('/api/datasets/{dataset_id}/projects')
async def dataset_library_use(dataset_id: str, name: str = Form(...)):
    async with inference_lock:
        try: return tabular.create_project(dataset_id,name) if tabular.exists('datasets',dataset_id) else library.create_project(dataset_id, name)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.post('/api/workshop/datasets/{project_id}/source')
async def workshop_source(project_id: str, source_dataset_id: str = Form(...)):
    async with inference_lock:
        try: return library.bind_project(project_id, source_dataset_id)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.post('/api/datasets/{dataset_id}/samples')
async def library_sample(dataset_id: str, label: str = Form(...), text: str = Form(''), sample: UploadFile | None = File(None)):
    try:
        library.source(dataset_id)
        content = await sample.read(8 * 1024 * 1024 + 1) if sample else b''
        if len(content) > 8 * 1024 * 1024: raise HTTPException(413, '样本超过 8 MB。')
        async with inference_lock:
            return await run_in_threadpool(add_sample, dataset_id, label, text, sample.filename if sample else '', content, True)
    except ValueError as exc: raise HTTPException(400, str(exc))
    finally:
        if sample: await sample.close()


@app.get('/api/datasets/{dataset_id}/samples/{sample_id}')
def library_sample_file(dataset_id: str, sample_id: str):
    try: return FileResponse(sample_path(dataset_id, sample_id, canonical=True))
    except ValueError as exc: raise HTTPException(404, str(exc))


@app.delete('/api/datasets/{dataset_id}/samples/{sample_id}')
async def library_sample_remove(dataset_id: str, sample_id: str):
    async with inference_lock:
        try: return remove_sample(dataset_id, sample_id, canonical=True)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.post('/api/datasets/{dataset_id}/classes')
async def library_class(dataset_id: str, label: str = Form(...), previous: str = Form(''), remove: bool = Form(False)):
    async with inference_lock:
        try: return update_class(dataset_id, label, previous, remove, canonical=True)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.put('/api/datasets/{dataset_id}/annotations/{sample_id}')
async def detection_annotation(dataset_id: str, sample_id: str, payload: dict):
    from .detection_data import save_annotation
    async with inference_lock:
        try:
            return save_annotation(dataset_id,sample_id,payload.get('boxes'),payload.get('status'),payload.get('expected_revision'))
        except ValueError as exc: raise HTTPException(400,str(exc))


@app.get('/api/datasets/{dataset_id}/versions/{revision}')
def library_version(dataset_id: str, revision: int):
    try: return tabular.dataset_detail(dataset_id,revision) if tabular.exists('datasets',dataset_id) else library.version_detail(dataset_id, revision)
    except ValueError as exc: raise HTTPException(404, str(exc))


@app.get('/api/datasets/{dataset_id}/versions/{revision}/samples/{sample_id}')
def library_version_sample(dataset_id: str, revision: int, sample_id: str):
    try:
        path, suffix = library.version_sample(dataset_id, revision, sample_id)
        return FileResponse(path, media_type={'.jpg': 'image/jpeg', '.wav': 'audio/wav', '.txt': 'text/plain'}[suffix])
    except ValueError as exc: raise HTTPException(404, str(exc))

@app.get('/api/workshop/datasets/{dataset_id}')
def workshop_project(dataset_id: str):
    try: return tabular.project_detail(dataset_id) if tabular.exists('projects',dataset_id) else project_detail(dataset_id)
    except ValueError as exc: raise HTTPException(404, str(exc))

@app.patch('/api/workshop/datasets/{dataset_id}')
async def workshop_rename(dataset_id: str, name: str = Form(...)):
    async with inference_lock:
        try: return tabular.rename('projects',dataset_id,name) if tabular.exists('projects',dataset_id) else rename_project(dataset_id, name)
        except ValueError as exc: raise HTTPException(400, str(exc))

@app.delete('/api/workshop/datasets/{dataset_id}')
async def workshop_delete(dataset_id: str):
    async with inference_lock:
        try: return tabular.remove('projects',dataset_id) if tabular.exists('projects',dataset_id) else delete_project(dataset_id)
        except ValueError as exc: raise HTTPException(404, str(exc))

@app.post('/api/workshop/datasets/{dataset_id}/samples')
async def workshop_sample(dataset_id: str, label: str = Form(...), text: str = Form(''), sample: UploadFile | None = File(None)):
    try:
        content = await sample.read(8 * 1024 * 1024 + 1) if sample else b''
        if len(content) > 8 * 1024 * 1024: raise HTTPException(413, '样本超过 8 MB。')
        async with inference_lock:
            return await run_in_threadpool(add_sample, dataset_id, label, text, sample.filename if sample else '', content)
    except ValueError as exc: raise HTTPException(400, str(exc))
    finally:
        if sample: await sample.close()

@app.get('/api/workshop/datasets/{dataset_id}/samples')
def workshop_samples(dataset_id: str):
    try: return dataset_samples(dataset_id)
    except ValueError as exc: raise HTTPException(404, str(exc))

@app.get('/api/workshop/datasets/{dataset_id}/samples/{sample_id}')
def workshop_sample_file(dataset_id: str, sample_id: str):
    try: return FileResponse(sample_path(dataset_id, sample_id))
    except ValueError as exc: raise HTTPException(404, str(exc))

@app.delete('/api/workshop/datasets/{dataset_id}/samples/{sample_id}')
async def workshop_sample_remove(dataset_id: str, sample_id: str):
    async with inference_lock:
        try: return remove_sample(dataset_id, sample_id)
        except ValueError as exc: raise HTTPException(400, str(exc))

@app.post('/api/workshop/datasets/{dataset_id}/classes')
async def workshop_class(dataset_id: str, label: str = Form(...), previous: str = Form(''), remove: bool = Form(False)):
    async with inference_lock:
        try: return update_class(dataset_id, label, previous, remove)
        except ValueError as exc: raise HTTPException(400, str(exc))

@app.post('/api/workshop/datasets/{dataset_id}/train')
async def workshop_train(dataset_id: str, learning_rate: float = Form(.01), epochs: int = Form(50),
                         batch_size: int = Form(16), validation_split: float = Form(.2), continue_training: bool = Form(False),
                         image_backbone: str = Form('mobilenet'), text_backbone: str = Form('tfidf'), stream: bool = Form(False),
                         image_size: int = Form(320)):
    if inference_lock.locked(): raise HTTPException(429, '本机正在处理另一项任务，请稍后重试。')
    settings = {'learning_rate': learning_rate, 'epochs': epochs, 'batch_size': batch_size,
                'validation_split': validation_split, 'image_backbone': image_backbone, 'text_backbone': text_backbone, 'image_size':image_size}
    if stream:
        # The worker owns the lock independently of the HTTP connection. Closing
        # a tab cannot release the CPU lock while its training thread still runs.
        queue = asyncio.Queue()
        loop = asyncio.get_running_loop()

        def report(event):
            loop.call_soon_threadsafe(queue.put_nowait, event)

        async def worker():
            try:
                result = await run_in_threadpool(train_dataset, dataset_id, settings, continue_training, report)
                queue.put_nowait({'type': 'complete', 'model': result})
            except ValueError as exc:
                queue.put_nowait({'type': 'error', 'message': str(exc)})
            except Exception:
                logging.exception('Workshop training failed')
                queue.put_nowait({'type': 'error', 'message': '训练未完成，请检查样本或查看启动窗口。'})
            finally:
                inference_lock.release()

        # Reserve the slot before returning the HTTP headers. Otherwise two
        # simultaneous streams can both pass the busy check and queue training.
        await inference_lock.acquire()
        task = asyncio.create_task(worker())
        training_tasks.add(task)
        task.add_done_callback(training_tasks.discard)

        async def events():
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=10)
                except asyncio.TimeoutError:
                    yield json.dumps({'type': 'heartbeat'}) + '\n'
                    continue
                yield json.dumps(event, ensure_ascii=False) + '\n'
                if event['type'] in {'complete', 'error'}:
                    break
        return StreamingResponse(events(), media_type='application/x-ndjson', headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})
    async with inference_lock:
        try: return await run_in_threadpool(train_dataset, dataset_id,
                    settings, continue_training)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.post('/api/courses/lesson-three/projects')
async def lesson_three_create(source_dataset_id: str = Form(...), name: str = Form(...)):
    async with inference_lock:
        try: return course_three.create(source_dataset_id, name)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.get('/api/workshop/datasets/{project_id}/lesson-three')
def lesson_three_detail(project_id: str):
    try: return course_three.get(project_id)
    except ValueError as exc: raise HTTPException(404, str(exc))


@app.put('/api/workshop/datasets/{project_id}/lesson-three')
async def lesson_three_notes(project_id: str, payload: dict):
    async with inference_lock:
        try: return course_three.growth(project_id, payload)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.post('/api/workshop/datasets/{project_id}/lesson-three/models')
async def lesson_three_model(project_id: str, slot: str = Form(...), model_id: str = Form(...)):
    async with inference_lock:
        try: return course_three.pin(project_id, slot, model_id)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.post('/api/workshop/datasets/{project_id}/lesson-three/trials')
async def lesson_three_trial(project_id: str, truth: str = Form(''), outside: bool = Form(False), guess: str = Form(...), condition: str = Form(...), sample: UploadFile = File(...)):
    try:
        content = await sample.read(8 * 1024 * 1024 + 1)
        async with inference_lock:
            return await run_in_threadpool(course_three.trial, project_id, content, truth, outside, guess, condition)
    except ValueError as exc: raise HTTPException(400, str(exc))
    finally: await sample.close()


@app.get('/api/workshop/datasets/{project_id}/lesson-three/trials/{trial_id}/image')
def lesson_three_trial_image(project_id: str, trial_id: str):
    try: return FileResponse(course_three.trial_path(project_id, trial_id))
    except ValueError as exc: raise HTTPException(404, str(exc))


@app.post('/api/workshop/datasets/{project_id}/lesson-three/trials/{trial_id}/compare')
async def lesson_three_compare(project_id: str, trial_id: str):
    async with inference_lock:
        try: return await run_in_threadpool(course_three.compare, project_id, trial_id)
        except ValueError as exc: raise HTTPException(400, str(exc))


@app.post('/api/workshop/datasets/{project_id}/lesson-three/supplements')
async def lesson_three_supplement(project_id: str, label: str = Form(...), sample: UploadFile = File(...)):
    try:
        content = await sample.read(8 * 1024 * 1024 + 1)
        async with inference_lock:
            return await run_in_threadpool(course_three.supplement, project_id, content, label)
    except ValueError as exc: raise HTTPException(400, str(exc))
    finally: await sample.close()

@app.post('/api/workshop/models/{model_id}/evaluate')
async def workshop_evaluate(model_id: str, text: str = Form(''), sample: UploadFile | None = File(None)):
    try:
        content = await sample.read(8 * 1024 * 1024 + 1) if sample else b''
        if len(content) > 8 * 1024 * 1024: raise HTTPException(413, '测试样本超过 8 MB。')
        return await run_in_threadpool(evaluate, model_id, text, content, sample.filename if sample else '')
    except ValueError as exc: raise HTTPException(400, str(exc))
    finally:
        if sample: await sample.close()

@app.get('/api/workshop/models/{model_id}/export')
def workshop_export(model_id: str, format: str = 'json'):
    try:
        model, _ = get_model(model_id)
        if model['kind'] == 'detection' and format in {'onnx','bundle','pt'}:
            from .detection_training import export
            content,extension = export(model_id,format)
            return Response(content,media_type='application/zip' if extension=='zip' else 'application/octet-stream',headers={'Content-Disposition':f'attachment; filename="detector-{model_id}.{extension}"'})
        if format == 'onnx':
            content, _ = export_onnx(model)
            return Response(content, media_type='application/octet-stream', headers={'Content-Disposition': f'attachment; filename="student-model-{model_id}.onnx"'})
        if format == 'bundle':
            return Response(export_bundle(model), media_type='application/zip', headers={'Content-Disposition': f'attachment; filename="student-model-{model_id}-onnx.zip"'})
        if format != 'json': raise ValueError('请选择 JSON、ONNX 或 ONNX完整包。')
        return JSONResponse(model, headers={'Content-Disposition': f'attachment; filename="student-model-{model_id}.json"'})
    except ValueError as exc: raise HTTPException(404, str(exc))

@app.get('/api/workshop/models/{model_id}')
def workshop_model(model_id: str):
    try:
        model, _ = get_model(model_id)
        return model
    except ValueError as exc: raise HTTPException(404, str(exc))

@app.post('/api/workshop/models/{model_id}/deploy')
def workshop_deploy(model_id: str):
    try: return deploy(model_id)
    except ValueError as exc: raise HTTPException(400, str(exc))

@app.get('/api/workshop/share/{token}')
def workshop_share(token: str):
    try: return shared_model(token)
    except ValueError as exc: raise HTTPException(404, str(exc))

@app.post('/api/workshop/share/{token}/evaluate')
async def workshop_share_evaluate(token: str, text: str = Form(''), sample: UploadFile | None = File(None)):
    try:
        info = shared_model(token)
    except ValueError as exc:
        raise HTTPException(404, str(exc))
    return await workshop_evaluate(info['model_id'], text, sample)

@app.get('/share/{token}')
def workshop_share_page(token: str):
    # The page renders the API's explanation for an expired share link.
    try:
        shared_model(token)
        status = 200
    except ValueError:
        status = 404
    return FileResponse(ROOT / 'static' / 'workshop-share.html', status_code=status)

@app.post('/api/infer')
async def infer(task: str = Form(...), threshold: float = Form(.35), image: UploadFile = File(...)):
    if task not in TASKS or TASKS[task].get('kind') is not None:
        raise HTTPException(400, '请选择有效的视觉任务。')
    if not .1 <= threshold <= .9:
        raise HTTPException(400, '置信度阈值应在 0.1 到 0.9 之间。')
    try:
        data = await image.read(MAX_BYTES + 1)
    finally:
        await image.close()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, '图片超过 12 MB，请压缩后重试。')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as source:
                if source.format not in {'JPEG', 'PNG', 'WEBP', 'BMP'}:
                    raise HTTPException(415, '请选择 JPG、PNG、WebP 或 BMP 图片。')
                oriented = ImageOps.exif_transpose(source)
                if task == 'doodle' and (oriented.mode in ('RGBA', 'LA') or 'transparency' in oriented.info):
                    rgba = oriented.convert('RGBA')
                    oriented = Image.alpha_composite(Image.new('RGBA', rgba.size, 'white'), rgba)
                rgb = oriented.convert('RGB')
                rgb.thumbnail((1600, 1600))
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise HTTPException(400, '图片无法读取或分辨率过大，请换一张图片。')
    if inference_lock.locked():
        raise HTTPException(429, INFERENCE_BUSY)
    async with inference_lock:
        try:
            return await run_in_threadpool(engine.infer, task, rgb, threshold)
        except FileNotFoundError as exc:
            raise HTTPException(503, f'缺少模型文件：{Path(exc.filename or str(exc)).name}。请检查 checkpoints 文件夹。')
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        except Exception:
            logging.exception('Inference failed: %s', task)
            raise HTTPException(500, '推理未完成，请换一张图片重试，或查看启动窗口中的错误信息。')

@app.post('/api/semantic/compare')
async def semantic_compare(request: Request):
    from . import semantic
    try:
        texts = semantic.validate_texts(await request.json())
    except (ValueError, UnicodeDecodeError, RecursionError) as exc:
        message = str(exc) if type(exc) is ValueError else '句子格式无效，请重新输入。'
        raise HTTPException(400, message)
    if inference_lock.locked():
        raise HTTPException(429, '本机正在处理另一项任务，请稍后再比较。')
    async with inference_lock:
        try:
            return await run_in_threadpool(semantic.compare, texts)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        except (FileNotFoundError, ImportError):
            raise HTTPException(503, '本机BGE模型或运行组件缺失，请完整复制便携版后重试。')
        except Exception:
            logging.exception('Semantic similarity failed')
            raise HTTPException(500, '本次比较未完成，请稍后重试。')


@app.post('/api/courses/lesson-ten/generate')
async def lesson_ten_generate(request: Request):
    from . import course_ten
    return await course_text(request, course_ten.validate, course_ten.create)


@app.post('/api/courses/notice/extract')
async def notice_extract(request: Request):
    from . import course_notice
    return await course_text(request, course_notice.validate, course_notice.extract)


async def course_text(request, validate, generate):
    try:
        data = validate(await request.json())
    except (ValueError, UnicodeDecodeError, RecursionError) as exc:
        raise HTTPException(400, str(exc) if type(exc) is ValueError else '课程文字请求格式无效。')
    if inference_lock.locked():
        raise HTTPException(429, INFERENCE_BUSY)
    async with inference_lock:
        try:
            return await run_in_threadpool(generate, data)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        except CourseServiceBusy:
            raise HTTPException(429, INFERENCE_BUSY)
        except RuntimeError as exc:
            raise HTTPException(503, str(exc))
        except Exception:
            logging.exception('Course text generation failed')
            raise HTTPException(500, '本次生成未完成，请稍后重试。')


@app.post('/api/lab')
async def lab(lab_id: str = Form(...), action: str = Form(''), text: str = Form(''), style: str = Form('水彩'), image: UploadFile | None = File(None), history: str = Form('[]')):
    if lab_id not in TASKS or TASKS[lab_id].get('kind') != 'lab':
        raise HTTPException(400, '请选择有效的 AI 体验。')
    if lab_id in {'poetry', 'chat', 'summary', 'translation'}:
        conversation = []
        if lab_id == 'chat':
            if not text.strip() or len(text) > 1000:
                raise HTTPException(400, '请输入1–1000字的消息。')
            try:
                if len(history) > 24000:
                    raise ValueError()
                conversation = json.loads(history)
                if not isinstance(conversation, list) or len(conversation) > 12 or len(conversation) % 2:
                    raise ValueError()
                for index, message in enumerate(conversation):
                    expected = 'user' if index % 2 == 0 else 'assistant'
                    if (not isinstance(message, dict) or message.get('role') != expected or
                            not isinstance(message.get('content'), str) or not message['content'].strip() or len(message['content']) > 2000):
                        raise ValueError()
                conversation = [{'role': item['role'], 'content': item['content']} for item in conversation]
            except (ValueError, TypeError, RecursionError):
                raise HTTPException(400, '对话记录格式无效，请新建对话后重试。')
        if inference_lock.locked():
            raise HTTPException(429, INFERENCE_BUSY)
        async with inference_lock:
            worker = {'poetry': lambda: poetry(text, action or 'generate'), 'chat': lambda: chat(text, conversation), 'summary': lambda: summarize(text), 'translation': lambda: translate(text, action or 'auto')}[lab_id]
            try:
                return await run_in_threadpool(worker)
            except ValueError as exc:
                raise HTTPException(400, str(exc))
    if lab_id in {'stt', 'tts'}:
        raise HTTPException(400, '语音功能在浏览器中直接完成，无需调用本机模型。')
    if lab_id in {'ocr', 'qr', 'palette'}:
        if image is None:
            raise HTTPException(422, '请先添加一张图片。')
        try:
            data = await image.read(12 * 1024 * 1024 + 1)
        finally:
            await image.close()
        if len(data) > 12 * 1024 * 1024:
            raise HTTPException(413, '图片超过 12 MB，请压缩后重试。')
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('error', Image.DecompressionBombWarning)
                with Image.open(io.BytesIO(data)) as source:
                    if source.format not in {'JPEG', 'PNG', 'WEBP', 'BMP'}:
                        raise HTTPException(415, '请选择 JPG、PNG、WebP 或 BMP 图片。')
                    picture = ImageOps.exif_transpose(source).convert('RGB')
                    picture.thumbnail((1800, 1800))
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
            raise HTTPException(400, '图片无法读取，请换一张清晰图片。')
        if inference_lock.locked():
            raise HTTPException(429, INFERENCE_BUSY)
        async with inference_lock:
            try:
                if lab_id == 'ocr': return await run_in_threadpool(ocr, picture)
                if lab_id == 'qr': return await run_in_threadpool(qr, picture)
                return await run_in_threadpool(palette, picture)
            except ImportError:
                raise HTTPException(503, 'OCR 组件尚未安装，请重新运行安装开发环境脚本。')
            except Exception:
                logging.exception('Lab failed: %s', lab_id)
                raise HTTPException(500, '这项体验暂时没有完成，请换一张输入重试。')

@app.post('/api/surf/track')
async def surf_track(image: UploadFile = File(...), previous_x: float | None = Form(None)):
    if previous_x is not None and not 0 <= previous_x <= 1:
        raise HTTPException(400, '位置参数无效。')
    try:
        data = await image.read(1024 * 1024 + 1)
    finally:
        await image.close()
    if len(data) > 1024 * 1024:
        raise HTTPException(413, '取景图片过大，请重新开启摄像头。')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as source:
                if source.format not in {'JPEG', 'PNG', 'WEBP'}:
                    raise HTTPException(415, '取景图片格式无效。')
                frame = ImageOps.exif_transpose(source).convert('RGB')
                frame.thumbnail((640, 480))
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise HTTPException(400, '无法读取摄像头画面，请重新开启摄像头。')
    if inference_lock.locked():
        raise HTTPException(429, '本机正在处理其他画面，请稍后重试。')
    async with inference_lock:
        try:
            return await run_in_threadpool(engine.track_player, frame, previous_x)
        except FileNotFoundError:
            raise HTTPException(503, '缺少人体检测模型，请检查 checkpoints/cocodetect.onnx。')
        except Exception:
            logging.exception('Surf tracking failed')
            raise HTTPException(500, '人体追踪暂不可用，请重新开启摄像头或选择键盘模式。')

@app.post('/api/meme/track')
async def meme_track(image: UploadFile = File(...)):
    try:
        data = await image.read(1024 * 1024 + 1)
    finally:
        await image.close()
    if len(data) > 1024 * 1024:
        raise HTTPException(413, '取景图片过大，请重新开启摄像头。')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as source:
                if source.format not in {'JPEG', 'PNG', 'WEBP'}:
                    raise HTTPException(415, '取景图片格式无效。')
                frame = ImageOps.exif_transpose(source).convert('RGB')
                frame.thumbnail((640, 480))
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise HTTPException(400, '无法读取摄像头画面，请重新开启摄像头。')
    if inference_lock.locked():
        raise HTTPException(429, '本机正在处理其他画面，请稍后重试。')
    async with inference_lock:
        try:
            return await run_in_threadpool(engine.track_face, frame)
        except FileNotFoundError:
            raise HTTPException(503, '缺少人脸模型，请检查 checkpoints/face106.onnx 和 assets 文件夹。')
        except Exception:
            logging.exception('Face sticker tracking failed')
            raise HTTPException(500, '人脸追踪暂不可用，请重新开启摄像头。')

@app.websocket('/api/voice-dino/listen')
async def voice_dino_listen(socket: WebSocket):
    from .voice_commands import VoiceSession
    # The microphone channel is available only to this local website.
    origin = socket.headers.get('origin', '')
    host = socket.headers.get('host', '')
    if origin not in {f'http://{host}', f'https://{host}'}:
        await socket.close(code=1008)
        return
    await socket.accept()
    if voice_lock.locked():
        await socket.send_json({'type': 'error', 'message': '另一个页面正在使用声音控制，请先关闭那里的麦克风。'})
        await socket.close(code=1013)
        return
    async with voice_lock:
        try:
            session = await run_in_threadpool(VoiceSession)
            await socket.send_json({'type': 'ready', 'model': 'Zipformer 中文口令 · 本机离线'})
            while True:
                event = await asyncio.wait_for(socket.receive(), timeout=15)
                if event['type'] == 'websocket.disconnect':
                    break
                pcm = event.get('bytes')
                if pcm is None:
                    raise ValueError('请使用网页上的麦克风按钮发送声音。')
                commands = await run_in_threadpool(session.accept, pcm)
                for command in commands:
                    await socket.send_json(command)
        except WebSocketDisconnect:
            pass
        except (FileNotFoundError, ImportError):
            await socket.send_json({'type': 'error', 'message': '离线口令模型或组件缺失，请检查程序文件。'})
            await socket.close(code=1011)
        except (ValueError, asyncio.TimeoutError) as error:
            await socket.send_json({'type': 'error', 'message': str(error) or '没有收到麦克风声音，请重新开启。'})
            await socket.close(code=1008)
        except Exception:
            logging.exception('Voice command streaming failed')
            try:
                await socket.send_json({'type': 'error', 'message': '声音控制暂不可用，请重新开启麦克风。'})
                await socket.close(code=1011)
            except RuntimeError:
                pass


@app.post('/api/voice-assistant/transcribe')
async def assistant_transcribe(request: Request):
    from .voice_assistant import MAX_AUDIO_BYTES, transcribe
    origin = request.headers.get('origin', '')
    host = request.headers.get('host', '')
    if origin not in {f'http://{host}', f'https://{host}'}:
        raise HTTPException(403, '请从本站的语音指令助手录音。')
    if request.headers.get('content-type', '').split(';')[0] != 'application/octet-stream':
        raise HTTPException(415, '请使用网页上的录音按钮。')
    # Refuse competing jobs before buffering their audio.
    if assistant_lock.locked():
        raise HTTPException(429, '本机正在识别另一句话，请稍后重试。')
    async with assistant_lock:
        data = bytearray()
        async def read_body():
            async for chunk in request.stream():
                if len(data) + len(chunk) > MAX_AUDIO_BYTES:
                    raise HTTPException(413, '录音超过20秒，请分成短句。')
                data.extend(chunk)
        try:
            await asyncio.wait_for(read_body(), timeout=15)
        except asyncio.TimeoutError:
            raise HTTPException(408, '声音上传超时，请重试。')
        try:
            return await run_in_threadpool(transcribe, bytes(data))
        except ValueError as error:
            raise HTTPException(400, str(error))
        except (FileNotFoundError, ImportError):
            raise HTTPException(503, '本地语音模型或组件缺失，请检查程序文件。')
        except Exception:
            logging.exception('Assistant sentence transcription failed')
            raise HTTPException(500, '本机语音识别暂不可用，可以先用文字输入。')

from .image_search_api import routes as image_search_routes
app.include_router(image_search_routes(inference_lock))
from .tabular_api import routes as tabular_routes
app.include_router(tabular_routes(inference_lock))
from .course_four_api import routes as course_four_routes
app.include_router(course_four_routes(inference_lock))
from .course_twelve_api import routes as course_twelve_routes
app.include_router(course_twelve_routes(inference_lock))
from .prompt_image import routes as prompt_image_routes
app.include_router(prompt_image_routes(inference_lock))

app.mount('/static', StaticFiles(directory=ROOT / 'static'), name='static')

@app.get('/')
def index():
    return FileResponse(ROOT / 'static' / 'index.html')




