"""Vendor a pinned browser Python runtime and its verified teaching packages."""
import argparse
import concurrent.futures
import hashlib
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'static/vendor/pyodide-0.27.7'
BASE = 'https://fastly.jsdelivr.net/pyodide/v0.27.7/full/'
# Pin the runtime and lock file. Dependency hashes come from this lock file.
PYODIDE = {
    'pyodide-lock.json': '9c45b916001a750f4102fc287494f3eab215909c7535c626a20db80fd6333e2c',
    'pyodide.js': 'b4cb23a53aba19c221659b9fb40a2f18281d685691dc06647fb0afd0681baf98',
    'pyodide.mjs': '04c052c815abb0bf2981fa38c2dfa58e3120ee5288c956df2b2a15e301782c5f',
    'pyodide.asm.js': '6b4c90de5b7172873f04f21884d0e9d2274e305fe32116558fe3e4fbe3618d51',
    'pyodide.asm.wasm': 'a50dd1843f805a0b7c45b61037ee0d7b26dfe85efe0e18ef95a34ad24e401f5f',
    'python_stdlib.zip': '16611534726e5d8ac2bd8f926410b2dcb8d6f49aa24913463533b457a2115c16',
}


def download(url, target, digest=None):
    if target.is_file() and (not digest or hashlib.sha256(target.read_bytes()).hexdigest() == digest):
        return
    # The large WASM and SciPy files may be unavailable on one CDN mirror.
    urls = [url]
    if url.startswith(BASE):
        urls.append(url.replace('fastly.jsdelivr.net', 'cdn.jsdelivr.net'))
        if target.name == 'pyodide.asm.wasm':
            urls.insert(0, url.replace('fastly.jsdelivr.net', 'gcore.jsdelivr.net'))
        elif target.name.startswith('scipy-'):
            urls.insert(0, url.replace('fastly.jsdelivr.net', 'testingcf.jsdelivr.net'))
    for source in urls:
        try:
            with urllib.request.urlopen(source, timeout=45) as response:
                data = response.read()
            if digest and hashlib.sha256(data).hexdigest() != digest:
                raise ValueError('Checksum mismatch: ' + target.name)
            break
        except (OSError, ValueError) as error:
            if source == urls[-1]:
                raise
            print(f'{target.name}: {error}, retrying another mirror', flush=True)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(target.suffix + '.download')
    temporary.write_bytes(data); temporary.replace(target)
    print(target.name + ' ' + str(len(data)), flush=True)


def main():
    import tarfile
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--python-only', action='store_true', help='Skip KaTeX and release metadata')
    args = parser.parse_args()
    DEST.mkdir(parents=True, exist_ok=True)
    download(BASE+'pyodide-lock.json', DEST/'pyodide-lock.json', PYODIDE['pyodide-lock.json'])
    lock=json.loads((DEST/'pyodide-lock.json').read_text(encoding='utf-8'))
    selected=set()
    def include(name):
        if name in selected:return
        selected.add(name)
        for dependency in lock['packages'][name]['depends']:include(dependency)
    for name in ['numpy','matplotlib','scikit-learn','pandas']:include(name)
    jobs = [(BASE + name, DEST / name, digest) for name, digest in PYODIDE.items() if name != 'pyodide-lock.json']
    for name in selected:
        p=lock['packages'][name];jobs.append((BASE+p['file_name'],DEST/p['file_name'],p['sha256']))
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda args:download(*args),jobs))
    if args.python_only:
        print(f'Pyodide 0.27.7 ready: {len(selected)} packages verified.')
        return
    katex = ROOT / 'static/vendor/katex-0.16.22'
    package_file = ROOT / '.build-cache/katex-0.16.22.tgz'
    download('https://registry.npmjs.org/katex/-/katex-0.16.22.tgz', package_file)
    with tarfile.open(package_file,'r:gz') as source:
        for member in source.getmembers():
            name=member.name.removeprefix('package/')
            if member.isfile() and (name in ['dist/katex.min.js','dist/katex.min.css'] or name.startswith('dist/fonts/')):
                target=katex/name.removeprefix('dist/')
                target.parent.mkdir(parents=True,exist_ok=True)
                target.write_bytes(source.extractfile(member).read())
            if name=='LICENSE':(ROOT/'static/vendor/katex-LICENSE').write_bytes(source.extractfile(member).read())
    download('https://raw.githubusercontent.com/pyodide/pyodide/0.27.7/LICENSE',ROOT/'static/vendor/pyodide-LICENSE')
    files={p.relative_to(ROOT/'static/vendor').as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
           for directory in [DEST,katex] for p in directory.rglob('*') if p.is_file()}
    manifest={'pyodide':'0.27.7','katex':'0.16.22','packages':sorted(selected),'files':files,
              'bytes':sum((ROOT/'static/vendor'/name).stat().st_size for name in files)}
    (ROOT/'static/vendor/course-runtime-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    print(json.dumps({'files':len(files),'bytes':manifest['bytes'],'packages':sorted(selected)}),flush=True)


if __name__ == '__main__':
    main()
