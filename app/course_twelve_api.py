"""Explicit local classroom actions, serialized with workshop inference."""
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from .backend_tasks import run_in_threadpool
from . import course_twelve as lesson


def routes(lock):
    router = APIRouter(prefix='/api/workshop/datasets/{project_id}/lesson-twelve')

    async def call(fn, *args):
        async with lock:
            try:
                return await run_in_threadpool(fn, *args)
            except ValueError as exc:
                raise HTTPException(400, str(exc))

    @router.get('')
    def detail(project_id: str):
        try:
            return lesson.get(project_id)
        except ValueError as exc:
            raise HTTPException(404, str(exc))

    @router.post('/runs')
    async def create(project_id: str, model_id: str = Form(...), reason: str = Form(...)):
        return await call(lesson.create, project_id, model_id, reason)

    @router.post('/runs/{run_id}/photos')
    async def photo(project_id: str, run_id: str, pool: str = Form(...), truth: str = Form(...),
                    condition: str = Form(...), guess: str = Form(''), sample: UploadFile = File(...)):
        try:
            return await call(lesson.add_photo, project_id, run_id, await sample.read(8 * 1024 * 1024 + 1), pool, truth, condition, guess)
        finally:
            await sample.close()

    @router.get('/runs/{run_id}/photos/{sample_id}')
    def image(project_id: str, run_id: str, sample_id: str):
        try:
            return FileResponse(lesson.photo_path(project_id, run_id, sample_id))
        except ValueError as exc:
            raise HTTPException(404, str(exc))

    @router.delete('/runs/{run_id}/photos/{sample_id}')
    async def remove(project_id: str, run_id: str, sample_id: str):
        return await call(lesson.remove_photo, project_id, run_id, sample_id)

    @router.post('/runs/{run_id}/test')
    async def test(project_id: str, run_id: str):
        return await call(lesson.test, project_id, run_id)

    @router.post('/runs/{run_id}/outside/{sample_id}/test')
    async def outside(project_id: str, run_id: str, sample_id: str):
        return await call(lesson.outside_test, project_id, run_id, sample_id)

    @router.post('/runs/{run_id}/used-for-improvement')
    async def retire(project_id: str, run_id: str):
        return await call(lesson.retire, project_id, run_id)

    return router
