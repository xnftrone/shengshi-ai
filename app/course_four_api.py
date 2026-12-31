"""Persistent lesson 4 operations share the existing local CPU lock."""
import asyncio
import json
import logging
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from .backend_tasks import run_in_threadpool
from . import course_four as lesson

running=set()


def routes(lock):
    router=APIRouter(prefix='/api/workshop/datasets/{project_id}/lesson-four')

    @router.get('')
    def detail(project_id:str):
        try:return lesson.get(project_id)
        except ValueError as exc:raise HTTPException(404,str(exc))

    async def call(fn,*args):
        async with lock:
            try:return await run_in_threadpool(fn,*args)
            except ValueError as exc:raise HTTPException(400,str(exc))

    @router.post('/experiments')
    async def create(project_id:str,model_id:str=Form(...),name:str=Form(...)):
        return await call(lesson.create,project_id,model_id,name)

    @router.post('/experiments/{experiment_id}/photos')
    async def photo(project_id:str,experiment_id:str,pool:str=Form(...),truth:str=Form(...),condition:str=Form(...),guess:str=Form(''),sample:UploadFile=File(...)):
        try:return await call(lesson.add_photo,project_id,experiment_id,pool,await sample.read(8*1024*1024+1),truth,condition,guess)
        finally:await sample.close()

    @router.get('/experiments/{experiment_id}/photos/{pool}/{sample_id}')
    def image(project_id:str,experiment_id:str,pool:str,sample_id:str):
        try:return FileResponse(lesson.image_path(project_id,experiment_id,pool,sample_id))
        except ValueError as exc:raise HTTPException(404,str(exc))

    @router.delete('/experiments/{experiment_id}/photos/{pool}/{sample_id}')
    async def remove(project_id:str,experiment_id:str,pool:str,sample_id:str):
        return await call(lesson.remove_photo,project_id,experiment_id,pool,sample_id)

    @router.post('/experiments/{experiment_id}/seal')
    async def seal(project_id:str,experiment_id:str):return await call(lesson.seal,project_id,experiment_id)

    @router.post('/experiments/{experiment_id}/train')
    async def train(project_id:str,experiment_id:str,slot:str=Form(...),epochs:int=Form(...)):
        if lock.locked():raise HTTPException(429,'本机正在处理另一项任务，请稍后刷新核对。')
        queue=asyncio.Queue();loop=asyncio.get_running_loop()
        def report(event):loop.call_soon_threadsafe(queue.put_nowait,event)
        async def worker():
            try:
                result=await run_in_threadpool(lesson.train,project_id,experiment_id,slot,epochs,report)
                queue.put_nowait({'type':'complete','detail':result})
            except ValueError as exc:queue.put_nowait({'type':'error','message':str(exc)})
            except Exception:
                logging.exception('Lesson four training failed')
                queue.put_nowait({'type':'error','message':'训练未完成，请稍后刷新检查记录。'})
            finally:
                lock.release()
        # Reserve before sending headers. The worker keeps the slot even if
        # the client disconnects without reading the first event.
        await lock.acquire()
        task=asyncio.create_task(worker());running.add(task);task.add_done_callback(running.discard)
        async def events():
            while True:
                try:event=await asyncio.wait_for(queue.get(),timeout=10)
                except asyncio.TimeoutError:event={'type':'heartbeat'}
                yield json.dumps(event,ensure_ascii=False)+'\n'
                if event['type'] in ['complete','error']:break
        return StreamingResponse(events(),media_type='application/x-ndjson',headers={'Cache-Control':'no-cache'})

    @router.post('/experiments/{experiment_id}/validate')
    async def validate(project_id:str,experiment_id:str,guess:str=Form(...)):
        return await call(lesson.validate,project_id,experiment_id,guess)

    @router.post('/experiments/{experiment_id}/choose')
    async def choose(project_id:str,experiment_id:str,slot:str=Form(...),reason:str=Form(...)):
        return await call(lesson.choose,project_id,experiment_id,slot,reason)

    @router.post('/experiments/{experiment_id}/test')
    async def test(project_id:str,experiment_id:str):return await call(lesson.test,project_id,experiment_id)

    @router.put('/experiments/{experiment_id}/notes')
    async def notes(project_id:str,experiment_id:str,payload:dict):return await call(lesson.notes,project_id,experiment_id,payload)

    return router
