"""Portable ONNX model plus explicit, reproducible input preprocessing."""
import io
import json
import zipfile

import numpy as np
import onnx
from google.protobuf.message import DecodeError
from onnx import TensorProto, helper, numpy_helper

from .workshop_learning import FEATURE_MODELS
from .workshop_text import model_directory


def _backbone(path):
    try:
        network = onnx.load(str(path))
    except (OSError, DecodeError) as exc:
        raise ValueError('无法读取特征模型，请检查 checkpoints 中的模型文件后再导出。') from exc
    if not network.graph.input or not network.graph.output:
        raise ValueError('特征模型缺少输入或输出，请检查模型文件后再导出。')
    return network


def _feature_norm(network, tensors, source, output):
    # ReduceL2 moved axes from an attribute to a tensor input in opset 18.
    opset = next((item.version for item in network.opset_import if not item.domain), 0)
    if opset >= 18:
        tensors.append(numpy_helper.from_array(np.array([1], dtype=np.int64), 'student_norm_axes'))
        return helper.make_node('ReduceL2', [source, 'student_norm_axes'], [output], keepdims=1)
    return helper.make_node('ReduceL2', [source], [output], axes=[1], keepdims=1)


def export_onnx(model):
    if not model.get('algorithm', '').endswith('-v2'):
        raise ValueError('这个项目使用旧版算法，请重新训练一次后导出 ONNX。')
    weights = np.asarray(model['weights'], dtype=np.float32)
    bias = np.asarray(model['bias'], dtype=np.float32)
    nodes, tensors = [], []
    head_input = 'student_head_features'
    if model['kind'] == 'image':
        network = _backbone(FEATURE_MODELS[model.get('backbone', 'mobilenet')])
        original_input = network.graph.input[0].name
        for node in network.graph.node:
            for index, value in enumerate(node.input):
                if value == original_input:
                    node.input[index] = 'normalized_pixels'
        tensors = [numpy_helper.from_array(np.array([.485, .456, .406], dtype=np.float32)[None, :, None, None], 'image_mean'),
                   numpy_helper.from_array(np.array([.229, .224, .225], dtype=np.float32)[None, :, None, None], 'image_std'),
                   numpy_helper.from_array(np.array(1e-8, dtype=np.float32), 'norm_epsilon'),
                   numpy_helper.from_array(np.array(10, dtype=np.float32), 'feature_scale')]
        nodes = [helper.make_node('Sub', ['images', 'image_mean'], ['centered_pixels']),
                 helper.make_node('Div', ['centered_pixels', 'image_std'], ['normalized_pixels'])]
        nodes.extend(network.graph.node)
        feature_name = network.graph.output[0].name
        nodes += [_feature_norm(network, tensors, feature_name, 'feature_norm'),
                  helper.make_node('Max', ['feature_norm', 'norm_epsilon'], ['safe_norm']),
                  helper.make_node('Div', [feature_name, 'safe_norm'], ['unit_features']),
                  helper.make_node('Mul', ['unit_features', 'feature_scale'], [head_input])]
        tensors.extend(network.graph.initializer)
        inputs = [helper.make_tensor_value_info('images', TensorProto.FLOAT, ['batch', 3, 224, 224])]
        opsets = list(network.opset_import)
        preprocessing = {'input': 'images', 'shape': ['batch', 3, 224, 224], 'dtype': 'float32',
                         'range': [0, 1], 'color': 'RGB', 'resize': 'shortest edge 256, bicubic',
                         'crop': 'center crop 224 x 224', 'normalization': 'mean/std included in ONNX'}
    elif model['kind'] == 'sentiment' and model.get('text_backbone') == 'bge-small-zh-v1.5':
        network = _backbone(model_directory() / 'model.onnx')
        nodes = list(network.graph.node)
        tensors = list(network.graph.initializer)
        tensors += [numpy_helper.from_array(np.array(0, dtype=np.int64), 'student_cls_index'),
                    numpy_helper.from_array(np.array(1e-8, dtype=np.float32), 'student_norm_epsilon'),
                    numpy_helper.from_array(np.array(5, dtype=np.float32), 'student_feature_scale')]
        nodes += [helper.make_node('Gather', ['last_hidden_state', 'student_cls_index'], ['student_cls'], axis=1),
                  _feature_norm(network, tensors, 'student_cls', 'student_feature_norm'),
                  helper.make_node('Max', ['student_feature_norm', 'student_norm_epsilon'], ['student_safe_norm']),
                  helper.make_node('Div', ['student_cls', 'student_safe_norm'], ['student_unit_features']),
                  helper.make_node('Mul', ['student_unit_features', 'student_feature_scale'], [head_input])]
        inputs, opsets = list(network.graph.input), list(network.opset_import)
        preprocessing = {'inputs': ['input_ids', 'attention_mask', 'token_type_ids'], 'dtype': 'int64',
                         'shape': ['batch', 'sequence_length'], 'method': 'BGE-small-zh-v1.5 local WordPiece tokenizer',
                         'tokenizer': 'tokenizer.json', 'max_length': 512, 'truncation': True,
                         'pooling': 'CLS token; L2 norm x5 included in ONNX', 'instruction_prefix': None}
    else:
        head_input = 'features'
        inputs = [helper.make_tensor_value_info('features', TensorProto.FLOAT, ['batch', weights.shape[0]])]
        opsets = [helper.make_opsetid('', 17)]
        preprocessing = {'input': 'features', 'shape': ['batch', weights.shape[0]], 'dtype': 'float32',
                         'method': 'Chinese character 1/2/3-gram TF-IDF, L2 norm x5' if model['kind'] == 'sentiment' else 'PCM16 WAV -> log-mel time-frequency grid (32 x 20), normalized',
                         'processor': model['preprocessor']}
    tensors += [numpy_helper.from_array(weights, 'student_weights'), numpy_helper.from_array(bias, 'student_bias')]
    nodes += [helper.make_node('MatMul', [head_input, 'student_weights'], ['head_product']),
              helper.make_node('Add', ['head_product', 'student_bias'], ['student_logits']),
              helper.make_node('Softmax', ['student_logits'], ['probabilities'], axis=1)]
    graph = helper.make_graph(nodes, 'StudentClassifier', inputs,
                              [helper.make_tensor_value_info('probabilities', TensorProto.FLOAT, ['batch', len(model['labels'])])], tensors)
    network = helper.make_model(graph, opset_imports=opsets, producer_name='ZhiJue Workshop', ir_version=8)
    helper.set_model_props(network, {'labels': json.dumps(model['labels'], ensure_ascii=False),
                                    'preprocessing': json.dumps(preprocessing, ensure_ascii=False),
                                    'score_note': 'Softmax probabilities are not calibrated accuracy.'})
    try:
        onnx.checker.check_model(network)
    except onnx.checker.ValidationError as exc:
        raise ValueError('导出的 ONNX 模型未通过检查，请核对特征模型版本并重新训练。') from exc
    return network.SerializeToString(), preprocessing


def export_bundle(model):
    content, preprocessing = export_onnx(model)
    from pathlib import Path
    base = Path(__file__).parent
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('model.onnx', content)
        archive.writestr('labels.json', json.dumps(model['labels'], ensure_ascii=False, indent=2))
        archive.writestr('preprocessing.json', json.dumps(preprocessing, ensure_ascii=False, indent=2))
        archive.writestr('student-model.json', json.dumps(model, ensure_ascii=False))
        # Standalone inference script needs no source website or system training framework.
        archive.writestr('predict.py', '''import io, json, sys
from pathlib import Path
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from preprocessing_helpers import text_feature
from audio_preprocessing import audio_feature

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
root = Path(__file__).resolve().parent
meta = json.loads((root / 'student-model.json').read_text(encoding='utf-8'))
session = ort.InferenceSession(str(root / 'model.onnx'), providers=['CPUExecutionProvider'])
value = sys.argv[1]
if meta['kind'] == 'image':
    image = ImageOps.exif_transpose(Image.open(value)).convert('RGB')
    factor = 256 / min(image.size)
    image = image.resize((round(image.width * factor), round(image.height * factor)), Image.Resampling.BICUBIC)
    left, top = (image.width - 224) // 2, (image.height - 224) // 2
    array = np.asarray(image.crop((left, top, left + 224, top + 224)), dtype=np.float32) / 255
    feed = {'images': array.transpose(2, 0, 1)[None]}
elif meta['kind'] == 'sentiment':
    if meta.get('text_backbone') == 'bge-small-zh-v1.5':
        from text_preprocessing import bge_inputs
        feed = bge_inputs([value], root)
    else:
        feed = {'features': text_feature(value, meta['preprocessor'])[None]}
else:
    feed = {'features': audio_feature(Path(value).read_bytes())[None]}
probabilities = session.run(None, feed)[0][0]
print(json.dumps(dict(zip(meta['labels'], map(float, probabilities))), ensure_ascii=False))
''')
        # Copy only the pure preprocessing helpers, not website imports.
        source = (base / 'workshop_learning.py').read_text(encoding='utf-8')
        text_helpers = source[source.index('def text_tokens'):source.index('\ndef feature(')]
        archive.writestr('preprocessing_helpers.py', 'import re\nfrom collections import Counter\nimport numpy as np\n\n' + text_helpers)
        archive.writestr('audio_preprocessing.py', (base / 'workshop_audio.py').read_text(encoding='utf-8'))
        if model.get('text_backbone') == 'bge-small-zh-v1.5':
            archive.writestr('text_preprocessing.py', (base / 'workshop_text.py').read_text(encoding='utf-8'))
            for name in ['tokenizer.json', 'source.json', 'UPSTREAM_README.md', 'README.md']:
                try:
                    archive.write(model_directory() / name, name)
                except OSError as exc:
                    raise ValueError(f'无法读取 BGE 的 {name}，请补齐模型文件后再导出完整包。') from exc
        archive.writestr('README.txt', '学生训练模型\n\nmodel.onnx 为真实 ONNX 模型，labels.json 给出输出类别顺序。\n图片输入为 RGB float32 [N,3,224,224]，范围 0–1，归一化已包含在图中。\nTF-IDF 文本和声音 ONNX 接收预处理特征；BGE 文本 ONNX 包含特征模型与分类层，接收分词后的三个 int64 数组。\n完整过程见 preprocessing.json 和 predict.py。BGE 完整包包含分词器文件，单独 ONNX 需另备相同分词器。\n运行示例：python predict.py 图片路径 / WAV路径 / "测试句子"\n依赖：numpy, onnxruntime, Pillow；BGE 文本另需 tokenizers==0.22.1。声音输入为 0.2–5 秒 PCM16 WAV。\nSoftmax 分数未经校准，不等于实际正确率。\n图片模型含所选 MobileNetV4 或 DINOv2 权重；BGE 文本包含 BAAI/bge-small-zh-v1.5（MIT）权重，相关上游许可适用。\n')
    return buffer.getvalue()
