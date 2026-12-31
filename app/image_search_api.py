"""Image gallery/retrieval endpoints share the app's bounded CPU work lock."""
import json
import sqlite3

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from fastapi.routing import APIRoute

from . import image_search as search
from .backend_tasks import run_in_threadpool


def failure_message(error):
    if isinstance(error, search.FeatureUnavailable):
        return str(error)
    return '暂时无法读写图库，请检查存储空间和文件状态后重试。'


class GalleryRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request):
            try:
                return await handler(request)
            except (sqlite3.Error, search.FeatureUnavailable) as error:
                raise HTTPException(503, failure_message(error)) from error

        return handle


def routes(lock):
    router=APIRouter(prefix='/api/image-search',route_class=GalleryRoute)

    def idle():
        if lock.locked():raise HTTPException(429,'本机正在处理图片或训练，请稍后重试。')

    class IndexResponse(StreamingResponse):
        async def __call__(self, scope, receive, send):
            # Own the slot before sending headers, even if the first send stalls.
            idle()
            async with lock:
                await super().__call__(scope, receive, send)

    async def read(image):
        try:data=await image.read(search.MAX_IMAGE_BYTES+1)
        finally:await image.close()
        if len(data)>search.MAX_IMAGE_BYTES:raise HTTPException(413,'每张图片最大8MB，请缩小后重试。')
        return data

    @router.get('/sources')
    def sources():return search.sources()

    @router.post('/galleries')
    async def create(name:str=Form(...)):
        idle()
        async with lock:
            try:return await run_in_threadpool(search.create,name)
            except ValueError as error:raise HTTPException(400,str(error))

    @router.get('/source')
    def detail(source:str):
        try:return search.detail(source)
        except ValueError as error:raise HTTPException(404,str(error))

    @router.post('/galleries/{key}/images')
    async def upload(key:str,image:UploadFile=File(...)):
        idle();data=await read(image);idle()
        async with lock:
            try:return await run_in_threadpool(search.add,key,image.filename,data)
            except ValueError as error:raise HTTPException(400,str(error))

    @router.get('/galleries/{key}/images/{image_id}')
    def picture(key:str,image_id:str):
        try:return Response(search.image_bytes(key,image_id),media_type='image/jpeg',headers={'Cache-Control':'no-store'})
        except ValueError as error:raise HTTPException(404,str(error))

    @router.delete('/galleries/{key}/images/{image_id}')
    async def remove_image(key:str,image_id:str):
        idle()
        async with lock:
            try:return await run_in_threadpool(search.remove_image,key,image_id)
            except ValueError as error:raise HTTPException(404,str(error))

    @router.delete('/galleries/{key}')
    async def remove_gallery(key:str):
        idle()
        async with lock:
            try:return await run_in_threadpool(search.remove_gallery,key)
            except ValueError as error:raise HTTPException(404,str(error))

    @router.post('/index')
    async def index(request:Request,source:str=Form(...)):
        async def events():
            def line(value):return json.dumps(value,ensure_ascii=False)+'\n'
            try:
                state=await run_in_threadpool(search.detail,source)
                if not 0<state['count']<=search.MAX_IMAGES:raise ValueError('请先添加图片；单个图库最多1000张。')
                total=state['count'];done=0
                yield line({'done':0,'total':total})
                for item in state['items']:
                    if await request.is_disconnected():return
                    await run_in_threadpool(search.index_item,source,item)
                    done+=1;yield line({'done':done,'total':total})
                final=await run_in_threadpool(search.detail,source)
                if final['signature']!=state['signature']:raise ValueError('数据集已变化，请刷新后重新整理。')
                yield line({'complete':True,'source':source,'signature':final['signature'],'done':done,'total':total})
            except ValueError as error:yield line({'error':str(error)})
            except (sqlite3.Error, OSError, search.FeatureUnavailable) as error:
                yield line({'error':failure_message(error)})
        return IndexResponse(events(),media_type='application/x-ndjson',headers={'Cache-Control':'no-store'})

    @router.post('/search')
    async def query(source:str=Form(...),signature:str=Form(...),top_k:int=Form(5),image:UploadFile=File(...)):
        idle();data=await read(image);idle()
        async with lock:
            try:return await run_in_threadpool(search.search,source,data,top_k,signature)
            except ValueError as error:raise HTTPException(400,str(error))
    return router
