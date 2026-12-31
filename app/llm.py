"""Local GGUF runtime and optional loopback text service for two course tasks."""
import http.client
import json
import os
import re
from .catalog import CHECKPOINTS

MODEL_NAME = 'qwen2.5-1.5b-instruct-q4_k_m.gguf'
MODEL_PATH = CHECKPOINTS / MODEL_NAME
MODEL_LABEL = 'Qwen2.5-1.5B · Q4_K_M · CPU'
_model = None
_load_error = None

def model_available():
    return MODEL_PATH.is_file()

def _get_model():
    global _model, _load_error
    if _model is not None: return _model
    try:
        from llama_cpp import Llama
        _model = Llama(model_path=str(MODEL_PATH), n_ctx=2048,
                       n_threads=min(4, os.cpu_count() or 4), n_batch=128,
                       n_gpu_layers=0, verbose=False)
    except Exception:
        _load_error = '本机文本模型加载失败，请检查模型文件和运行组件后重试。'
        return None
    _load_error = None
    return _model


class ContextLimitError(ValueError):
    """The caller can shorten the input. Other model failures use the fallback."""


def chat_messages(model, prompt, system, history, max_tokens):
    """Keep complete recent turns within this CPU model's context window."""
    messages = [{'role': 'system', 'content': system}, *history, {'role': 'user', 'content': prompt}]
    budget = model.n_ctx() - max_tokens - 48
    def cost():
        return sum(len(model.tokenize(item['content'].encode('utf-8'), add_bos=False)) + 12 for item in messages)
    while len(messages) > 2 and cost() > budget:
        del messages[1:3]
    if cost() > budget:
        raise ContextLimitError('这条消息太长，请缩短后再发送。')
    return messages


def generate(prompt, system='你是一个友善、准确、简洁的中文助手。', max_tokens=180, temperature=.65, history=None, grammar=None, require_complete=False, keep_raw=False):
    global _load_error
    model = _get_model()
    if model is None: return None
    try:
        messages = (chat_messages(model, prompt, system, history, max_tokens) if history is not None else
                    [{'role':'system','content':system},{'role':'user','content':prompt}])
        options = {}
        if grammar is not None:
            from llama_cpp import LlamaGrammar
            options['grammar'] = LlamaGrammar.from_string(grammar, verbose=False)
        result = model.create_chat_completion(
            messages=messages,
            max_tokens=max_tokens, temperature=temperature, top_p=.9, repeat_penalty=1.08, **options)
        choice = result['choices'][0]
        _load_error = None
        if require_complete and choice.get('finish_reason') == 'length':
            return None
        raw = choice['message']['content']
        if not isinstance(raw, str):
            raise ValueError()
        return raw if keep_raw else raw.strip()
    except ContextLimitError:
        raise
    except Exception:
        _load_error = '本机文本模型生成失败，请稍后重试。'
        return None


SERVICE_TIMEOUT = 90
MAX_SERVICE_BYTES = 64 * 1024


class CourseServiceBusy(RuntimeError):
    """The configured text service is busy and the request can be retried."""


def _course_service(port, model, prompt, system, max_tokens, temperature):
    # Fixed loopback address. Do not use system proxies or follow redirects.
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=SERVICE_TIMEOUT)
    body = {'model': model, 'stream': False, 'reasoning_effort': 'none',
            'messages': [{'role': 'system', 'content': system}, {'role': 'user', 'content': prompt}],
            'max_tokens': max_tokens, 'temperature': temperature}
    try:
        conn.request('POST', '/v1/chat/completions', json.dumps(body).encode(),
                     {'Content-Type': 'application/json'})
        with conn.getresponse() as response:
            if response.status == 429:
                raise CourseServiceBusy
            if response.status != 200:
                raise RuntimeError(f'本机文本服务返回 HTTP {response.status}，请检查模型和服务配置。')
            data = response.read(MAX_SERVICE_BYTES + 1)
        if len(data) > MAX_SERVICE_BYTES:
            raise RuntimeError('本机文本服务返回内容过长，请检查生成设置。')
        result = json.loads(data)
        choice = result['choices'][0]
        if choice.get('finish_reason') != 'stop':
            raise RuntimeError('本机文本服务未完成生成，请重试或检查生成设置。')
        actual = result['model']
        raw = choice['message']['content']
        if not isinstance(actual, str) or not actual.strip() or not isinstance(raw, str) or not raw.strip():
            raise ValueError()
        return {'raw': raw, 'model': actual, 'source': '本机文本服务'}
    except TimeoutError:
        raise RuntimeError('本机文本服务响应超时，请稍后重试。') from None
    except (OSError, http.client.HTTPException):
        raise RuntimeError('无法连接本机文本服务，请检查端口和服务状态。') from None
    except (KeyError, IndexError, AttributeError, TypeError, ValueError, RecursionError):
        raise RuntimeError('本机文本服务返回格式无效，请检查模型名和回答内容。') from None
    finally:
        conn.close()


def course_generate(task, prompt, *, system, max_tokens, temperature, grammar):
    """Select only the explicitly configured service for this course task."""
    prefix = {'notice': 'ZHIJUE_NOTICE', 'poem': 'ZHIJUE_POEM'}[task]
    port = os.getenv(prefix + '_PORT', '').strip()
    model = os.getenv(prefix + '_MODEL', '').strip()
    if port or model:
        if not (re.fullmatch(r'[0-9]{1,5}', port) and 1 <= int(port) <= 65535 and model):
            raise RuntimeError(f'请同时配置有效的 {prefix}_PORT 和 {prefix}_MODEL，或同时清空以使用便携版。')
        return _course_service(int(port), model, prompt, system, max_tokens, temperature)
    raw = generate(prompt, system=system, max_tokens=max_tokens, temperature=temperature,
                   history=[], grammar=grammar, require_complete=True, keep_raw=True)
    if not raw or not raw.strip():
        raise RuntimeError('便携版文本模型未能完成生成，请检查模型文件和运行组件后重试。')
    return {'raw': raw, 'model': MODEL_LABEL, 'source': '便携版 GGUF'}


def status():
    return {'available': model_available(), 'loaded': _model is not None,
            'name': MODEL_NAME, 'label': MODEL_LABEL, 'error': _load_error}

def clean_lines(text):
    if not text: return []
    lines = []
    for raw in text.replace('\r','').split('\n'):
        line = raw.strip().strip('"“”*`')
        line = re.sub(r'^(?:第?[一二三四1-4]句?\s*[:：、.．-]?|[1-4]\s*[:：、.．-])', '', line).strip()
        if line and len(line) >= 4 and not line.startswith(('《','标题','诗名','作者','说明','注：','备注')):
            lines.append(line)
    if len(lines) < 4:
        for part in re.split(r'[。！？!?；;]', text):
            part = part.strip(' "“”*`')
            if len(part) >= 4 and part not in lines: lines.append(part)
    # A small model may repeat a line or include a wrapped duplicate. Keep
    # unique lines only; callers can safely fall back to their local corpus.
    unique = []
    for line in lines:
        if line not in unique and line.replace('，', '').replace('。', '') not in {x.replace('，', '').replace('。', '') for x in unique}:
            unique.append(line)
    return unique[:4]
