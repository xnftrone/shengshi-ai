"""Keep the classroom CPU slot until a synchronous worker really stops."""
import asyncio

from anyio import CancelScope
from starlette.concurrency import run_in_threadpool as _run_in_threadpool


async def run_in_threadpool(fn, *args, **kwargs):
    # Cancelling an asyncio waiter cannot stop a running Python thread. If we
    # unwind the caller's async with lock now, a second job can run beside it.
    work = asyncio.create_task(_run_in_threadpool(fn, *args, **kwargs))
    try:
        return await asyncio.shield(work)
    except asyncio.CancelledError:
        # Starlette disconnects can cancel an entire AnyIO scope. Also handle
        # repeated Task.cancel() while waiting for the worker to finish.
        with CancelScope(shield=True):
            while not work.done():
                try:
                    await asyncio.shield(work)
                except asyncio.CancelledError:
                    continue
                except Exception:
                    break
        if not work.cancelled():
            work.exception()  # consume late errors without replacing cancellation
        raise
