"""Isolated real YOLO training from reviewed student boxes and immutable data."""
import base64
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import uuid
import zipfile
from datetime import datetime,timezone
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image,ImageDraw,ImageFont

from .catalog import CHECKPOINTS,ROOT
from . import detection_data as data


def parameters(values):
    values=values or {}
    try:
        result={'epochs':int(values.get('epochs',20)),'batch_size':int(values.get('batch_size',2)),
                'learning_rate':float(values.get('learning_rate',.001)),'validation_split':float(values.get('validation_split',.2)),
                'image_size':int(values.get('image_size',320))}
    except (ValueError,TypeError,OverflowError) as exc:
        raise ValueError('检测训练参数格式无效。') from exc
    if not (1<=result['epochs']<=100 and result['batch_size'] in (1,2,4,8) and .0001<=result['learning_rate']<=.01
            and result['image_size'] in (320,416,512,640) and result['validation_split'] in (.2,.3)):
        raise ValueError('CPU 检测训练：轮次 1–100、批次 1/2/4/8、学习率 0.0001–0.01、尺寸 320/416/512/640、验证比例 20%/30%。')
    return result


def split_images(images,classes,fraction):
    """Group identical image bytes before splitting to prevent duplicate leakage."""
    groups={}
    for image in images:
        groups.setdefault(image['sha256'],[]).append(image)
    if len(groups)<4:
        raise ValueError('至少需要 4 张不同内容的已确认图片，用于分开训练与验证；重复上传的图片只算一组。')
    class_ids={row['id'] for row in classes}
    membership={digest:{box['class_id'] for row in rows for box in row['boxes']} for digest,rows in groups.items()}
    for cls in classes:
        if sum(cls['id'] in labels for labels in membership.values())<2:
            raise ValueError(f'“{cls["label"]}”至少需要在 2 张不同图片中画框，才能同时训练和验证。建议每类准备 20–50 张。')
    selected=set()
    def can_reserve(digest):
        remaining=set(groups)-selected-{digest}
        return all(any(cls in membership[item] for item in remaining) for cls in class_ids)
    order=sorted(groups,key=lambda key:hashlib.sha256(('42'+key).encode()).hexdigest())
    for cls in sorted(class_ids):
        if any(cls in membership[item] for item in selected): continue
        candidate=next((item for item in order if item not in selected and cls in membership[item] and can_reserve(item)),None)
        if candidate is None:
            raise ValueError('当前图片组合无法让每个类别同时出现在训练集和验证集，请补充不同图片。')
        selected.add(candidate)
    target=max(1,round(len(groups)*fraction))
    for digest in order:
        if len(selected)>=target:break
        if digest not in selected and can_reserve(digest):selected.add(digest)
    train=[row for digest,rows in groups.items() if digest not in selected for row in rows]
    validation=[row for digest,rows in groups.items() if digest in selected for row in rows]
    return train,validation


def _held_out_from_history(root, prior, validation):
    """Rebuild past splits from frozen snapshots before reusing learned weights."""
    from .workshop import get_model
    held_out = {row['sha256'] for row in validation}
    checked, revisions = set(), set()
    try:
        while prior['id'] not in checked:
            checked.add(prior['id'])
            revision = int(prior['revision'])
            if revision not in revisions:
                snapshot = json.loads((root / 'versions' / f'v{revision}.json').read_text(encoding='utf-8'))
                train, _ = split_images(snapshot['samples'], snapshot['classes'], prior['settings']['validation_split'])
                if any(row['sha256'] in held_out for row in train):
                    return False
                revisions.add(revision)
            if not prior.get('resumed_from'):
                return True
            prior, _ = get_model(prior['resumed_from'])
    except (OSError, ValueError, KeyError, TypeError):
        # If older records cannot prove the split, start with the base weights.
        return False
    return False


def prepare(project_id,settings,continue_training=False):
    from . import workshop as work
    from .dataset_library import save_version
    project,model_root=work._project(project_id)
    dataset_id=project['dataset_id']; detail=data.detail(dataset_id)
    classes=detail['dataset'].get('detection_classes',[])
    if not classes:raise ValueError('请先创建至少一个类别，并在图片中画框。')
    if any(row['status']=='unlabeled' for row in detail['images']):
        raise ValueError('还有未确认的图片，请逐张完成画框并保存，或确认无目标。')
    if not detail['images']:raise ValueError('请先上传和标注图片。')
    version=save_version(dataset_id)
    root=work.WORK_ROOT/dataset_id
    snapshot=json.loads((root/'versions'/f'v{version["revision"]}.json').read_text(encoding='utf-8'))
    train,val=split_images(snapshot['samples'],classes,settings['validation_split'])
    mapping={item['id']:index for index,item in enumerate(classes)}
    weights=CHECKPOINTS/'workshop_yolo11n/yolo11n.pt'; resumed=None
    if continue_training and project.get('latest_model_id'):
        prior,prior_root=work.get_model(project['latest_model_id'])
        if (prior.get('algorithm')=='yolo11n-detection-v2' and prior.get('dataset_id')==dataset_id
                and prior.get('class_ids')==list(mapping) and prior.get('labels')==[c['label'] for c in classes]
                and prior['settings']['validation_split']==settings['validation_split']
                and _held_out_from_history(root, prior, val)):
            weights=prior_root/('detector-'+prior['id'])/'best.pt'; resumed=prior['id']
    if not weights.is_file():
        if resumed:
            raise ValueError('缺少上次检测模型权重，请关闭“继续训练”后重试。')
        raise ValueError('缺少 YOLO11n 预训练权重，请完整复制便携版。')
    model_id=uuid.uuid4().hex[:12]
    artifacts=model_root/('detector-'+model_id); artifacts.mkdir(parents=True)
    try:
        dataset=artifacts/'work'/'dataset'
        for partition,images in [('train',train),('val',val)]:
            for folder in ['images','labels']:(dataset/folder/partition).mkdir(parents=True,exist_ok=True)
            for image in images:
                shutil.copy2(root/'blobs'/image['sha256'],dataset/'images'/partition/(image['id']+'.jpg'))
                lines=[]
                for box in image['boxes']:
                    lines.append(f'{mapping[box["class_id"]]} {box["x"]+box["width"]/2:.8f} {box["y"]+box["height"]/2:.8f} {box["width"]:.8f} {box["height"]:.8f}')
                (dataset/'labels'/partition/(image['id']+'.txt')).write_text('\n'.join(lines),encoding='utf-8')
        # JSON is valid YAML, including Unicode paths and quoted student labels.
        specification=dataset/'dataset.yaml'
        specification.write_text(json.dumps({'path':str(dataset.resolve()),'train':'images/train','val':'images/val',
                                             'names':{index:f'class_{index}' for index,item in enumerate(classes)}},ensure_ascii=False),encoding='utf-8')
        job={'weights':str(weights.resolve()),'output':str((artifacts/'work').resolve()),'data':str(specification.resolve()),
             'settings':settings,'labels':[item['label'] for item in classes],'training_count':len(train)}
        job_path=artifacts/'job.json'; data.atomic(job_path,job)
    except Exception:
        # Preparation may fail before train() owns the job (for example, a failed copy).
        shutil.rmtree(artifacts)
        raise
    return {'id':model_id,'artifacts':artifacts,'job':job_path,'classes':classes,'version':version,'train':train,'val':val,
            'project_id':project_id,'dataset_id':dataset_id,'resumed':resumed,'model_root':model_root}


def train(project_id,values,continue_training,progress):
    settings=parameters(values); task=prepare(project_id,settings,continue_training)
    artifacts=task['artifacts']; log=[]
    try:
        if progress:progress({'type':'detection_prepare','message':f'准备 CPU 训练：{len(task["train"])} 张训练 / {len(task["val"])} 张验证；首次加载可能稍慢。'})
        env={**os.environ,'PYTHONUNBUFFERED':'1','PYTHONUTF8':'1','YOLO_OFFLINE':'true','YOLO_AUTOINSTALL':'false'}
        child=subprocess.Popen([sys.executable,'-m','app.detection_worker',str(task['job'].resolve())],cwd=ROOT,
                               stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf-8',errors='replace',env=env,
                               creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
        try:
            for line in child.stdout:
                if line.startswith('ZHIJUE_EVENT '):
                    event=json.loads(line[len('ZHIJUE_EVENT '):])
                    if event['type']=='error':log.append(event['message'])
                    elif progress:progress(event)
                else:log.append(line.rstrip()); log=log[-100:]
            code=child.wait()
        finally:
            if child.poll() is None:child.terminate();child.wait(timeout=20)
        if code or not (artifacts/'work/result.json').is_file():
            (artifacts/'training-error.log').write_text('\n'.join(log),encoding='utf-8')
            raise ValueError('目标检测训练未完成。请检查标注、降低图片尺寸或批次后重试；详细原因已写入本项目训练日志。')
        result=json.loads((artifacts/'work/result.json').read_text(encoding='utf-8'))
        shutil.copy2(result['weights'],artifacts/'best.pt'); shutil.copy2(result['onnx'],artifacts/'model.onnx')
        metrics=result['metrics']; curve=result['curve']
        small_dataset=len(task['train'])<=100
        strategy_note='小样本训练：固定基础特征网络，训练检测部分，使用梯度累积和学习率预热。' if small_dataset else '微调全部检测网络，使用梯度累积和学习率预热。'
        model={'id':task['id'],'project_id':project_id,'dataset_id':task['dataset_id'],'kind':'detection','algorithm':'yolo11n-detection-v2',
               'labels':[c['label'] for c in task['classes']],'class_ids':[c['id'] for c in task['classes']],
               'colors':[c['color'] for c in task['classes']],'sample_count':len(task['train'])+len(task['val']),
               'training_count':len(task['train']),'validation_count':len(task['val']),'settings':settings,
               'revision':task['version']['revision'],'dataset_version':task['version'],'metrics':metrics,'curve':curve,
               'resumed_from':task['resumed'],'resume_note':('从上次检测权重继续微调。' if task['resumed'] else '从 YOLO11n 通用预训练权重开始。')+strategy_note,
               'training_strategy':result['training_strategy'],
               'best_epoch':max(curve,key=lambda p:p['map50_95'])['epoch'] if curve else None,
               'created_at':datetime.now(timezone.utc).isoformat(timespec='microseconds')}
        shutil.rmtree(artifacts/'work'); task['job'].unlink()
        data.atomic(task['model_root']/('model-'+model['id']+'.json'),model)
        return model
    except Exception:
        # Failed attempts contain only a diagnostic, never another copy of source samples.
        if (artifacts/'training-error.log').is_file():
            shutil.rmtree(artifacts/'work')
            task['job'].unlink(missing_ok=True)
        else:
            shutil.rmtree(artifacts)
        raise


def predict(model,root,content):
    from .detection_infer import image_input,decode
    try:
        with Image.open(io.BytesIO(content)) as source: pixels,image,transform=image_input(source,model['settings']['image_size'])
    except Exception as exc:raise ValueError('请上传有效的新测试图片。') from exc
    options=ort.SessionOptions();options.intra_op_num_threads=4;options.inter_op_num_threads=1
    file=root/('detector-'+model['id'])/'model.onnx'
    try:
        session=ort.InferenceSession(str(file),options,providers=['CPUExecutionProvider'])
    except Exception as exc:
        raise ValueError('无法加载检测模型文件，请重新训练或选择其他训练记录。') from exc
    output=session.run(None,{session.get_inputs()[0].name:pixels})[0]
    objects=decode(output,model['labels'],image.size,transform)
    draw=ImageDraw.Draw(image)
    font_path=Path('C:/Windows/Fonts/msyh.ttc')
    font=ImageFont.truetype(str(font_path),max(14,round(image.width/60))) if font_path.is_file() else ImageFont.load_default()
    for item in objects:
        color=model['colors'][item['class_index']];draw.rectangle(item['box'],outline=color,width=max(2,round(image.width/300)))
        draw.text((item['box'][0]+3,item['box'][1]+2),f'{item["label"]} {item["score"]:.0%}',font=font,fill=color,stroke_width=1,stroke_fill='white')
    encoded=io.BytesIO();image.save(encoded,format='JPEG',quality=88)
    return {'kind':'detection','model_id':model['id'],'objects':objects,'width':image.width,'height':image.height,
            'image':'data:image/jpeg;base64,'+base64.b64encode(encoded.getvalue()).decode(),
            'score_note':'检测置信度未经校准；阈值 0.25，NMS IoU 0.45。'}


def export(model_id,format):
    from .workshop import get_model
    model,root=get_model(model_id); artifacts=root/('detector-'+model_id)
    file = artifacts / ('best.pt' if format == 'pt' else 'model.onnx')
    try:
        if format in ('pt','onnx'):
            return file.read_bytes(), format
    except OSError as exc:
        raise ValueError(f'无法读取检测模型 {file.name}，请检查训练记录或重新训练。') from exc
    output=io.BytesIO()
    with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as archive:
        try:
            archive.write(file, 'model.onnx')
        except OSError as exc:
            raise ValueError('无法读取检测模型 model.onnx，请检查训练记录或重新训练。') from exc
        archive.writestr('labels.json',json.dumps(model['labels'],ensure_ascii=False,indent=2))
        archive.writestr('student-model.json',json.dumps(model,ensure_ascii=False,indent=2))
        archive.writestr('preprocessing.json',json.dumps({'image_size':model['settings']['image_size'],'color':'RGB','range':[0,1],
                         'layout':'NCHW','resize':'aspect-preserving letterbox, pad 114','confidence':.25,'nms_iou':.45},indent=2))
        archive.write(ROOT/'app/detection_infer.py','detection_infer.py')
        archive.writestr('predict.py',"""import json,sys
from pathlib import Path
from PIL import Image
import onnxruntime as ort
from detection_infer import image_input,decode
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
root=Path(__file__).resolve().parent
model=json.loads((root/'student-model.json').read_text(encoding='utf-8'))
pixels,image,transform=image_input(Image.open(sys.argv[1]),model['settings']['image_size'])
session=ort.InferenceSession(str(root/'model.onnx'),providers=['CPUExecutionProvider'])
result=decode(session.run(None,{session.get_inputs()[0].name:pixels})[0],model['labels'],image.size,transform)
print(json.dumps(result,ensure_ascii=False,indent=2))
""")
        archive.writestr('README.txt','CPU inference: pip install numpy Pillow onnxruntime\nRun: python predict.py image.jpg\nBoxes: [left, top, right, bottom] in original image pixels.\nYOLO11 upstream model and Ultralytics AGPL-3.0 terms apply.\n')
    return output.getvalue(),'zip'
