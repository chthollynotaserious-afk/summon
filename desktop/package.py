"""Deterministic zip from a built native executable, pinned sources and notices.

Run with Python 3.10+ from a trusted source checkout, after cargo build --locked.
No repository program runs during packaging and no files from a user home or
live ledger are copied. Cargo metadata and license text come from the build.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import zipfile
from html.parser import HTMLParser
from pathlib import Path

DESKTOP = Path(__file__).resolve().parent
ROOT = DESKTOP.parent
WIN = 'x86_64-pc-windows-gnu'
LINUX = 'x86_64-unknown-linux-gnu'
NODE = 'node-v24.22.3-win-x64'
NODE_SHA256 = 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f'
EXTRA = {'taffy':'taffy','clipboard-win':'clipboard-win',
         **{f'lyon_{name}':'lyon' for name in ('algorithms','extra','geom','path')}}
# Keep web assets and browser transport, Pi host, tests and toolchains out.
CORE = (
    'background candidates codex dialogue frames generation implementation media '
    'paths room sandbox scope similar store strict-json selection summon temporary wish work'
).split()
PI = (
    'approval artifact cli cli-adapter client clients cloud commands config control conversation receipts chat-view '
    'demo demand gather assignments group group-run group-help group-view workspace workspace-edit workspace-native workspace-task workspace-run workspace-group workspace-panel review threads thread-view window-slot coordinator discover metered member-memory desk-handoff desk-memory desk-quota night watch-run watch-delivery timeline machine desktop-clients desktop-inventory desktop-project desktop-drop folder-reader folder-turn agy-tools native-tools brief brief-view desktop-memory desktop desktop-update update-archive update-install go local-context memory mentions native-memory native-session session-clients session-codex session-io desktop-sessions quota read-text routing '
    'runtime ui usage windows-text model-catalog desktop-models workspace-tier workspace-discussion workspace-discussion-view zip-read'
).split() + ['autofresh','windows-pin','watch-language','night-guard','night-native','night-progress','watch-observation','watch-host','desktop-reports','relay-review','desk-policy','desk-drive','desk-quality','desk-outbox','desk-supplement','desktop-discussions','drive-inbox','drive-pair',
  'general/space','general/plan','general/engine','general/run','general/browser','general/grant','general/ability','general/drive','general/desktop','general/view','general/unmet']
FILES = ['src/pi/ProjectBroker.exe',
         *[f'src/vendor/jsdiff/{name}' for name in ('LICENSE','README.md','patch/create.js','diff/line.js','diff/base.js','util/params.js')],
         'LICENSE', 'plugins/summon/skills/delegate/SKILL.md',
         'scripts/desktop.cjs','scripts/deepseek-balance.cjs','scripts/read-document.py','scripts/read-doc.cjs','scripts/pi-clients.cjs','scripts/pi-verify.cjs',
         'scripts/pi-windows.cjs','scripts/pi-doctor.cjs',
         'scripts/example-cli-bridge.cjs','config/pi.clients.example.json',
         'config/pi.demo.example.json','config/pi.example.json',
         *[f'src/{name}.cjs' for name in CORE],*[f'src/pi/{name}.cjs' for name in PI]]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def execute(*command):
    return subprocess.check_output(command, cwd=DESKTOP, encoding='utf-8').strip()


class NoticeText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts=[]

    def handle_data(self, data):
        self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag in ('br','p','h1','h2','h3','li','pre','tr'):
            self.parts.append('\n')


def rust_notices():
    doc=Path(execute('rustc','--print','sysroot'))/'share/doc/rust'
    parser=NoticeText()
    parser.feed((doc/'COPYRIGHT-library.html').read_text(encoding='utf8'))
    parser.close()
    notices=[''.join(parser.parts)]
    for file in sorted((doc/'licenses').glob('*.txt')):
        notices.extend([file.name,file.read_text(encoding='utf8')])
    return '\n\n'.join(notices).encode()


def credits(target):
    # Use the resolved normal dependency tree for the specified platform,
    # including procedural macros. Do not ship license files of unused features.
    tree=execute('cargo','tree','--locked','--offline','--target',target,
                 '--edges','normal','--prefix','none','--format','{p}')
    keys={(x.split()[0],x.split()[1][1:]) for x in tree.splitlines()}
    index=json.loads(execute('cargo','metadata','--locked','--offline','--format-version','1',
                            '--filter-platform',target))
    crates={(p['name'],p['version']):p for p in index['packages']}
    lines=['Summon Desktop',target,execute('rustc','--version'),execute('cargo','--version'),
           'Slint attribution: AboutSlint in the main window’s About screen.',
           'Slint desktop terms: LicenseRef-Slint-Royalty-free-2.0.','']
    notices=[]
    for key in sorted(keys):
        p=crates[key]
        if not p['source']:
            continue
        folder=Path(p['manifest_path']).parent
        name,version=key
        if name.startswith('i-slint-') or name in ('slint','slint-macros'):
            paths=[folder/'LICENSES/LicenseRef-Slint-Royalty-free-2.0.md']
        else:
            paths=[f for f in sorted(folder.iterdir()) if f.is_file() and
                   re.match(r'^(?:COPYING|UNLICENSE|LICEN[CS]E|NOTICE|COPYRIGHT)',f.name,re.I)]
            paths.extend(sorted((folder/'LICENSES').glob('*.txt')))
            if name in EXTRA:
                paths.append(DESKTOP/'notices'/(EXTRA[name]+'.txt'))
        if not paths:
            raise ValueError(f'license missing: {key}')
        lines.append(f"{name} {version}    {p['license']}    {p['repository'] or ''}")
        notices.extend(['='*72,lines[-1],', '.join(p['authors'])])
        for path in paths:
            notices.extend([path.name,path.read_text(encoding='utf-8')])
    return '\n'.join(lines).encode(),'\n\n'.join(notices).encode()


def portable_node(archive):
    if digest(archive.read_bytes())!=NODE_SHA256:
        raise ValueError('expected the unmodified official '+NODE+'.zip')
    with zipfile.ZipFile(archive) as z:
        return {'runtime/node.exe':z.read(NODE+'/node.exe'),
                'runtime/LICENSE.txt':z.read(NODE+'/LICENSE')}


VERSION = re.search(r'^version = "([^"]+)"', (DESKTOP/'Cargo.toml').read_text(), re.M)[1]
PACKAGES = ('Summon-windows-x64-portable.zip','Summon-windows-x64.zip','Summon-linux-x64.zip')


def identity(name):
    return dict(version=VERSION, package=name, schema=1)


def release_index(output):
    # Releases are assembled from the same three deterministic archives.
    # No signing secret, CI credential or generated index enters the ZIP.
    files=[]
    for name in PACKAGES:
        file=output/name
        if not file.is_file():
            return
        with zipfile.ZipFile(file) as z:
            if json.loads(z.read('Summon/UPDATE.json'))!=identity(name):
                raise ValueError('mix of different versions or package types')
        files.append(dict(name=name,size=file.stat().st_size,sha256=digest(file.read_bytes())))
    notes=(DESKTOP/'changes.txt').read_text(encoding='utf-8').strip()
    if not 1<=len(notes)<=2000:
        raise ValueError('expected concise release notes')
    data=dict(schema=1,version=VERSION,files=files,notes=notes)
    body=(json.dumps(data,separators=(',',':'),ensure_ascii=False)+'\n').encode('utf-8')
    (output/'desktop-update.json').write_bytes(body)
    print('Summon-Desktop-Tag: v'+VERSION,flush=True)
    print('Summon-Desktop-SHA256: '+digest(body),flush=True)


def write_zip(out,entries):
    entries['UPDATE.json']=(json.dumps(identity(out.name),separators=(',',':'))+'\n').encode('ascii')
    manifest=''.join(f'{digest(data)}  {name}\n' for name,data in sorted(entries.items()))
    entries['MANIFEST.sha256']=manifest.encode()
    out.parent.mkdir(exist_ok=True,parents=True)
    with zipfile.ZipFile(out,'w') as z:
        for name,data in sorted(entries.items()):
            info=zipfile.ZipInfo('Summon/'+name,(2000,1,1,0,0,0))
            info.create_system=3
            info.external_attr=(0o100755 if name in ('Summon','Summon.exe','runtime/node.exe') else 0o100644)<<16
            z.writestr(info,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(out) as z:
        for name,data in entries.items():
            if digest(z.read('Summon/'+name))!=digest(data):
                raise ValueError(f'archive verification failed for {name}')
        if any(x.lower().endswith(('.html','.sqlite','.env')) for x in z.namelist()):
            raise ValueError('unexpected archive content')
    print(out.name,out.stat().st_size,'bytes',digest(out.read_bytes()),flush=True)


def compute_entries():
    base=ROOT/'src/pi/compute'
    files={}
    pins=json.loads((DESKTOP/'compute-files.json').read_text(encoding='utf8'))
    for name,expected in pins.items():
        if not re.fullmatch(r'node_modules/[\w@./-]+',name) or '..' in name.split('/'):
            raise ValueError('unexpected compute path')
        file=base/name
        if file.resolve()!=file.absolute() or digest(file.read_bytes())!=expected:
            raise ValueError(f'compute dependency changed: {name}')
        files[f'src/pi/compute/{name}']=file.read_bytes()
    for name in ('desktop.cjs','drive.cjs','engine.cjs','members.cjs','orders.cjs','plan.cjs','view.cjs','workflow.cjs','package.json','package-lock.json'):
        files[f'src/pi/compute/{name}']=(base/name).read_bytes()
    return files


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target',choices=[WIN,LINUX,'x86_64-pc-windows-msvc'],required=True)
    parser.add_argument('--node-zip',type=Path,help='also create portable Windows archive with official Node.js 24.22.3')
    parser.add_argument('--output',type=Path,default=DESKTOP/'dist')
    parser.add_argument('--file-jobs',action='store_true',help='include scoped Desk compute and pinned WASM dependencies')
    args=parser.parse_args()
    win='-windows-' in args.target
    if args.node_zip and not win:
        parser.error('the optional Node binary is for x64 Windows only')
    exe='.exe' if win else ''
    build=Path(os.environ.get('CARGO_TARGET_DIR',DESKTOP/'target'))
    binary=build/args.target/'bundle'/('summon-desktop'+exe)
    entries={name:(ROOT/name).read_bytes() for name in FILES}
    if args.file_jobs:
        entries.update(compute_entries())
    entries['Summon'+exe]=binary.read_bytes()
    if not entries['Summon'+exe].startswith(b'MZ' if win else b'\x7fELF'):
        raise ValueError('unexpected target binary')
    entries['licenses/logos.md']=(ROOT/'ui/logos/NOTICE.md').read_bytes()
    entries['README.md']=(DESKTOP/'TRIAL.md').read_bytes()
    entries['README.en.md']=(DESKTOP/'README.en.md').read_bytes()
    entries['licenses/crates.txt'],entries['licenses/third-party.txt']=credits(args.target)
    entries['licenses/rust-library.txt']=rust_notices()
    entries['licenses/Cargo.lock']=(DESKTOP/'Cargo.lock').read_bytes()
    if args.target==WIN:
        entries['licenses/mingw-w64.txt']=(DESKTOP/'notices/mingw-w64.txt').read_bytes()
    output=args.output/('Summon-windows-x64.zip' if win else 'Summon-linux-x64.zip')
    write_zip(output,dict(entries))
    if args.node_zip:
        write_zip(args.output/'Summon-windows-x64-portable.zip',{**entries,**portable_node(args.node_zip)})

    release_index(args.output)


if __name__=='__main__':
    main()
