"""Local DINOv2 retrieval; all galleries and caches live outside portable code."""
import hashlib
import io
import re
import sqlite3
import time
import uuid
import warnings
from contextlib import contextmanager

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from . import dataset_library as library
from . import workshop as work
from .workshop_learning import image_session

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_IMAGES = 1000
MODEL = 'DINOv2 Small · 本机CPU'
# New preprocessing uses the whole image with square padding, never a hidden crop.
FEATURE_VERSION = 'dinov2-fd949720-square224-v1'


class FeatureUnavailable(RuntimeError):
    """The local model could not produce a usable image embedding."""


@contextmanager
def database():
    root = work.DATA_ROOT / 'image_search'
    root.mkdir(parents=True, exist_ok=True)
    db=sqlite3.connect(root/'galleries.sqlite3', timeout=10)
    try:
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        db.execute('PRAGMA secure_delete=ON')
        db.executescript('''
            CREATE TABLE IF NOT EXISTS galleries(id TEXT PRIMARY KEY, name TEXT NOT NULL, created REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY, gallery TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
                name TEXT NOT NULL, digest TEXT NOT NULL, jpeg BLOB NOT NULL, UNIQUE(gallery,digest));
            CREATE TABLE IF NOT EXISTS features(digest TEXT NOT NULL, version TEXT NOT NULL, vector BLOB NOT NULL,
                PRIMARY KEY(digest,version));
        ''')
        with db:
            yield db
    finally:
        db.close()

def identifier(value):
    if not isinstance(value, str) or not re.fullmatch('[a-f0-9]{12}', value):
        raise ValueError('图库或图片编号无效。')
    return value

def source_id(value):
    kind, _, key = value.partition(':')
    if kind not in {'gallery','dataset'}:
        raise ValueError('请先选择一个图库。')
    identifier(key)
    return kind, key

def gallery(db, key):
    row = db.execute('SELECT * FROM galleries WHERE id=?',(identifier(key),)).fetchone()
    if row is None:
        raise ValueError('找不到这个搜索图库，请重新选择。')
    return row

def decode_image(content):
    if not content or len(content)>MAX_IMAGE_BYTES:
        raise ValueError('每张图片需小于8MB，请选择JPG、PNG或WebP。')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error',Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(content)) as image:
                if image.format not in {'JPEG','PNG','WEBP'} or image.width*image.height>24_000_000:
                    raise ValueError('请使用2400万像素以内的JPG、PNG或WebP图片。')
                image = ImageOps.exif_transpose(image)
                image.thumbnail((1600,1600))
                if image.mode in {'RGBA','LA'} or 'transparency' in image.info:
                    rgba=image.convert('RGBA');rgb=Image.new('RGB',image.size,'white');rgb.paste(rgba,mask=rgba.getchannel('A'));image=rgb
                else:
                    image=image.convert('RGB')
                return image.copy()
    except (UnidentifiedImageError,OSError,Image.DecompressionBombError,Image.DecompressionBombWarning) as error:
        raise ValueError('图片无法读取，请换一张JPG、PNG或WebP。') from error

def feature(content):
    image=decode_image(content)
    image=ImageOps.contain(image,(224,224),Image.Resampling.BICUBIC)
    square=Image.new('RGB',(224,224),(124,116,104))
    square.paste(image,((224-image.width)//2,(224-image.height)//2))
    values=np.asarray(square,dtype=np.float32)/255
    values=(values-np.array([.485,.456,.406],dtype=np.float32))/np.array([.229,.224,.225],dtype=np.float32)
    try:
        session=image_session('dinov2')
        outputs=session.run(None,{session.get_inputs()[0].name:values.transpose(2,0,1)[None]})
        vector=np.asarray(outputs[0][0],dtype=np.float32)
        norm=float(np.linalg.norm(vector))
        if vector.shape!=(384,) or not np.isfinite(norm) or norm<1e-8:
            raise ValueError('Invalid DINOv2 embedding')
    except Exception as error:
        raise FeatureUnavailable('图片特征提取失败，请检查本机图像模型后重试。') from error
    return vector/norm

def stored_vector(row):
    # A damaged cache entry should be rebuilt, never used to rank a query.
    if row is None or not isinstance(row['vector'], bytes) or len(row['vector'])!=384*4:
        return None
    vector=np.frombuffer(row['vector'],dtype='<f4')
    if abs(float(np.linalg.norm(vector))-1)<.01:
        return vector
    return None

def cached(db, content):
    digest=hashlib.sha256(content).hexdigest()
    row=db.execute('SELECT vector FROM features WHERE digest=? AND version=?',(digest,FEATURE_VERSION)).fetchone()
    vector=stored_vector(row)
    if vector is not None:
        return vector.copy(),True
    vector=feature(content)
    db.execute('INSERT OR REPLACE INTO features VALUES(?,?,?)',(digest,FEATURE_VERSION,vector.astype('<f4').tobytes()))
    return vector,False

def create(name):
    name=str(name or '').strip()[:50]
    if not name:
        raise ValueError('请先给搜索图库起一个名称。')
    with database() as db:
        if db.execute('SELECT COUNT(*) FROM galleries').fetchone()[0]>=30:
            raise ValueError('最多创建30个搜索图库，请先删除不需要的图库。')
        key=uuid.uuid4().hex[:12]
        db.execute('INSERT INTO galleries VALUES(?,?,?)',(key,name,time.time()))
    return {'id':'gallery:'+key,'name':name,'kind':'gallery','count':0}

def sources():
    with database() as db:
        result=[{'id':'gallery:'+r['id'],'name':r['name'],'kind':'gallery','count':r['count']} for r in db.execute(
            'SELECT g.*,COUNT(i.id) AS count FROM galleries g LEFT JOIN images i ON g.id=i.gallery GROUP BY g.id ORDER BY g.created DESC')]
    # No dataset content, annotations or version snapshots are modified here.
    for row in library.list_library():
        if row['kind'] in {'image','detection'}:
            result.append({'id':'dataset:'+row['id'],'name':row['name'],'kind':'dataset','count':row['sample_count']})
    return result

def rows(source):
    kind,key=source_id(source)
    if kind=='gallery':
        with database() as db:
            meta=gallery(db,key)
            items=[dict(r) for r in db.execute('SELECT id,name,digest FROM images WHERE gallery=? ORDER BY rowid',(key,))]
            for item in items:
                item['url']=f'/api/image-search/galleries/{key}/images/{item["id"]}'
            return meta['name'],items
    meta=library.source(key)
    if meta['kind'] not in {'image','detection'}:
        raise ValueError('请选择图片分类或目标检测类型的数据集。')
    detail=work.dataset_samples(key,canonical=True)
    if meta['kind']=='detection':
        items=[{'id':r['id'],'name':r['name'],'url':r['url']} for r in detail['images']]
    else:
        items=[{'id':r['id'],'name':f'{g["label"]} · {r["id"]}','url':r['url']} for g in detail['classes'] for r in g['samples']]
    return meta['name'],items

def content(source,item):
    kind,key=source_id(source)
    if kind=='gallery':
        return image_bytes(key,item['id'])
    return work.sample_path(key,item['id'],canonical=True).read_bytes()

def signature(items):
    return hashlib.sha256('|'.join(item['id']+':'+item['digest'] for item in items).encode()).hexdigest()

def detail(source):
    name,items=rows(source)
    with database() as db:
        known=set()
        for row in db.execute('SELECT digest,vector FROM features WHERE version=?',(FEATURE_VERSION,)):
            if stored_vector(row) is not None:
                known.add(row['digest'])
    for item in items:
        if 'digest' not in item:
            item['digest']=hashlib.sha256(content(source,item)).hexdigest()
        item['indexed']=item['digest'] in known
    return {'id':source,'name':name,'items':items,'count':len(items),'indexed_count':sum(r['indexed'] for r in items),
            'signature':signature(items),'read_only':source.startswith('dataset:'),'limit':MAX_IMAGES}

def add(key,name,data):
    with database() as db:
        gallery(db,key)
        if db.execute('SELECT COUNT(*) FROM images WHERE gallery=?',(key,)).fetchone()[0]>=MAX_IMAGES:
            raise ValueError(f'每个搜索图库最多{MAX_IMAGES}张，请拆成多个图库。')
        image=decode_image(data)
        out=io.BytesIO();image.save(out,format='JPEG',quality=92)
        jpeg=out.getvalue();digest=hashlib.sha256(jpeg).hexdigest()
        previous=db.execute('SELECT id FROM images WHERE gallery=? AND digest=?',(key,digest)).fetchone()
        if previous:return {'id':previous['id'],'duplicate':True}
        cached(db,jpeg)
        image_id=uuid.uuid4().hex[:12]
        name=str(name or '未命名图片').replace('\\','/').split('/')[-1][:120]
        db.execute('INSERT INTO images VALUES(?,?,?,?,?)',(image_id,key,name,digest,jpeg))
    return {'id':image_id,'duplicate':False}

def image_bytes(key,image_id):
    with database() as db:
        gallery(db,key)
        row=db.execute('SELECT jpeg FROM images WHERE gallery=? AND id=?',(key,identifier(image_id))).fetchone()
        if not row:raise ValueError('这张图片已删除，请刷新图库。')
        return bytes(row['jpeg'])

def remove_image(key,image_id):
    with database() as db:
        gallery(db,key)
        removed=db.execute('SELECT digest FROM images WHERE gallery=? AND id=?',(key,identifier(image_id))).fetchone()
        if not db.execute('DELETE FROM images WHERE gallery=? AND id=?',(key,identifier(image_id))).rowcount:
            raise ValueError('找不到这张图片。')
        prune(db,[removed['digest']])
    return {'deleted':image_id}

def remove_gallery(key):
    with database() as db:
        gallery(db,key)
        digests=[r[0] for r in db.execute('SELECT digest FROM images WHERE gallery=?',(key,))]
        db.execute('DELETE FROM galleries WHERE id=?',(key,));prune(db,digests)
    return {'deleted':key}

def prune(db,digests):
    for digest in digests:
        db.execute('DELETE FROM features WHERE digest=? AND digest NOT IN (SELECT digest FROM images)',(digest,))

def index_item(source,item):
    with database() as db:
        _,hit=cached(db,content(source,item))
    return hit

def search(source,query,top_k,expected_signature):
    start=time.perf_counter()
    if top_k not in {3,5,10}:
        raise ValueError('请选择显示前3、5或10张。')
    state=detail(source)
    if not state['count']:raise ValueError('图库里还没有图片，请先添加图片。')
    if state['count']>MAX_IMAGES:raise ValueError(f'每次最多搜索{MAX_IMAGES}张，请选择较小的数据集。')
    if state['signature']!=expected_signature:raise ValueError('图库内容已变化，请刷新图库并重新整理后搜索。')
    if state['indexed_count']!=state['count']:raise ValueError('还有图片未整理特征，请先点击“整理图库”。')
    q=feature(query)
    ranked=[]
    with database() as db:
        for item in state['items']:
            row=db.execute('SELECT vector FROM features WHERE digest=? AND version=?',(item['digest'],FEATURE_VERSION)).fetchone()
            vector=stored_vector(row)
            if vector is None:raise ValueError('图库特征需要重建，请重新整理图库。')
            ranked.append({**{k:item[k] for k in ['id','name','url']},'score':round(float(np.clip(q@vector,-1,1)),4)})
    ranked.sort(key=lambda r:(-r['score'],r['id']))
    return {'source':source,'signature':state['signature'],'model':MODEL,'count':state['count'],'results':ranked[:top_k],
            'elapsed_ms':round((time.perf_counter()-start)*1000)}
