"""Opt-in on-device text-to-image generation. Importing this module never loads torch."""
import base64
from functools import lru_cache
import hashlib
import importlib.util
from io import BytesIO
import json
import os
from pathlib import Path
import time

from fastapi import APIRouter, HTTPException, Request
from .backend_tasks import run_in_threadpool

# Only the two tested, local fp16 safetensors variants. Do not infer a model ID
# from a directory label alone or accept model paths from the browser.
DENOISERS = {
    'bk-sdm-tiny': 'b844aff8b5994067e8ea495131e60212cf7dd945a02b683c3a7dce955ea44407',
    'bk-sdm-small': '7e1cde360cc827073faf6dbcf50a0a0ef949d45ec65f22b4d3ddbec662d5cf87',
}
SHARED = {
    'text_encoder/model.fp16.safetensors': '77795e2023adcf39bc29a884661950380bd093cf0750a966d473d1718dc9ef4e',
    'safety_checker/model.fp16.safetensors': '08902f19b1cfebd7c989f152fc0507bef6898c706a91d666509383122324b511',
    'vae/diffusion_pytorch_model.fp16.safetensors': '4fbcf0ebe55a0984f5a5e00d8c4521d52359af7229bb4d81890039d2aa16dd7c',
}
UNET = 'unet/diffusion_pytorch_model.fp16.safetensors'
CONFIGS = (
    'model_index.json', 'unet/config.json', 'vae/config.json', 'text_encoder/config.json',
    'scheduler/scheduler_config.json', 'safety_checker/config.json',
    'feature_extractor/preprocessor_config.json', 'tokenizer/merges.txt',
    'tokenizer/vocab.json', 'tokenizer/tokenizer_config.json', 'tokenizer/special_tokens_map.json',
)
SIZE, STEPS, GUIDANCE = 512, 18, 7.5


class NotReady(RuntimeError):
    """Configuration problems with safe messages for the classroom."""


class PromptProblem(ValueError):
    """A rejected input or output, safe to show without exposing model internals."""


def local_model():
    directory = os.environ.get('ZHIJUE_IMAGE_MODEL', '').strip()
    if not directory:
        raise NotReady('尚未启用本机生图。请按 docs/image-lab.md 设置 ZHIJUE_IMAGE_MODEL 并重启网站。')
    folder = Path(directory).expanduser()
    if folder.name not in DENOISERS:
        raise NotReady('模型目录名需为 bk-sdm-tiny 或 bk-sdm-small。请检查本机配置。')
    for filename in (*CONFIGS, *SHARED, UNET):
        if not (folder / filename).is_file():
            raise NotReady('本机生图模型缺少 ' + filename + '，请补齐资源再试。')
    for dependency in ('torch', 'diffusers', 'transformers', 'safetensors', 'accelerate'):
        if importlib.util.find_spec(dependency) is None:
            raise NotReady('缺少 ' + dependency + '，请在启动服务的 Python 环境安装 requirements-images.txt。')
    return folder


def verify_weights(folder):
    for name, expected in {**SHARED, UNET: DENOISERS[folder.name]}.items():
        digest = hashlib.sha256()
        with (folder / name).open('rb') as file:
            for block in iter(lambda: file.read(1024 * 1024), b''):
                digest.update(block)
        if digest.hexdigest() != expected:
            raise NotReady(name + ' 与实测版本不符。请按说明核对模型版本和文件完整性。')


@lru_cache(maxsize=1)
def load_pipeline(folder):
    verify_weights(folder)
    import torch
    from diffusers import StableDiffusionPipeline

    device = 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
    pipe = StableDiffusionPipeline.from_pretrained(
        str(folder), local_files_only=True, variant='fp16', use_safetensors=True,
        torch_dtype=torch.float16 if device != 'cpu' else torch.float32,
    )
    if pipe.safety_checker is None or pipe.feature_extractor is None:
        raise NotReady('缺少模型的输出检查组件，请补齐资源再试。')
    pipe.set_progress_bar_config(disable=True)
    return pipe.to(device), device


def validate(data):
    if not isinstance(data, dict) or set(data) != {'prompt', 'seed'}:
        raise ValueError('请只提供描述和随机种子。')
    prompt, seed = data['prompt'], data['seed']
    if not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 320:
        raise ValueError('请输入 1 到 320 个字符的描述。')
    try:
        prompt.encode('utf-8')
    except UnicodeError:
        raise ValueError('描述包含无效字符，请修改后重试。') from None
    if type(seed) is not int or not 0 <= seed <= 2147483647:
        raise ValueError('请填写 0 到 2147483647 之间的整数种子。')
    return prompt.strip(), seed

def generate(prompt, seed):
    started = time.perf_counter()
    folder = local_model()
    pipe, device = load_pipeline(folder)
    if len(pipe.tokenizer(prompt).input_ids) > pipe.tokenizer.model_max_length:
        raise PromptProblem('描述超过模型的词元上限。请缩短描述再试，以免遗漏末尾的内容。')
    import torch
    noise = torch.Generator(device='cpu').manual_seed(seed)
    with torch.inference_mode():
        result = pipe(prompt=prompt, generator=noise, width=SIZE, height=SIZE,
                      num_inference_steps=STEPS, guidance_scale=GUIDANCE)
    if result.nsfw_content_detected is None or any(result.nsfw_content_detected):
        raise PromptProblem('本次输出未通过图片检查，请改用适合课堂的场景再试。')
    image = result.images[0]
    if image.size != (SIZE, SIZE) or image.getbbox() is None:
        raise NotReady('模型没有得到可用图片，请检查推理环境。')
    buffer = BytesIO()
    image.save(buffer, format='PNG')
    png = buffer.getvalue()
    return {
        'prompt': prompt, 'seed': seed, 'model': 'nota-ai/' + folder.name, 'device': device,
        'steps': STEPS, 'guidance': GUIDANCE, 'width': SIZE, 'height': SIZE,
        'scheduler': type(pipe.scheduler).__name__, 'seconds': round(time.perf_counter() - started, 3),
        'sha256': hashlib.sha256(png).hexdigest(),
        'image': 'data:image/png;base64,' + base64.b64encode(png).decode('ascii'),
    }


def routes(inference_lock):
    router = APIRouter(prefix='/api/image-lab')

    @router.get('/status')
    def status():
        try:
            model = local_model()
        except NotReady as exc:
            return {'configured': False, 'detail': str(exc)}
        return {'configured': True, 'model': 'nota-ai/' + model.name, 'width': SIZE,
                'height': SIZE, 'steps': STEPS, 'guidance': GUIDANCE}

    @router.post('/generate')
    async def render(request: Request):
        if request.headers.get('content-type', '').split(';')[0].strip().lower() != 'application/json':
            raise HTTPException(415, '请提交 JSON 格式的描述和种子。')
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 8192:
                raise HTTPException(413, '生图请求过长，请缩短描述。')
            body.extend(chunk)
        try:
            data = json.loads(body)
        except (ValueError, RecursionError):
            raise HTTPException(400, '生图请求格式无效。') from None
        try:
            prompt, seed = validate(data)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from None
        if inference_lock.locked():
            raise HTTPException(429, '本机正在处理另一项任务，请稍后重试。')
        async with inference_lock:
            try:
                return await run_in_threadpool(generate, prompt, seed)
            except NotReady as exc:
                raise HTTPException(503, str(exc)) from None
            except PromptProblem as exc:
                raise HTTPException(422, str(exc)) from None
            except Exception:
                raise HTTPException(503, '本机生成失败，请检查模型文件、依赖版本和可用内存后重试。') from None
    return router
