# Produce a local, unsigned QA build. Stage the Windows preview separately.
from pathlib import Path
import subprocess, sys, zipfile, os, re
import package as pkg
root=Path(__file__).resolve().parents[1]
out=root.parent/'ux-build'/'preview-02'
stage=out/'build'
version=pkg.VERSION
target='x86_64-pc-windows-gnu'

def neutral():
    paths=[root/'desktop'/f for f in ('Cargo.toml','Cargo.lock')]+[root/'src/pi/ui-strings.json']
    paths+=list((root/'ui/logos').glob('*.svg'))
    for folder in ('src','ui'):
        paths+=list((root/'desktop'/folder).rglob('*'))
    for src in paths:
        if not src.is_file():continue
        dest=stage/src.relative_to(root)
        dest.parent.mkdir(parents=True,exist_ok=True)
        s=src.read_text(encoding='utf8')
        if src.name=='main.rs':
            s=s.replace('if guide::first() {','if false && guide::first() {')
        if src.name=='launcher.rs':
            s=s.replace('command.arg("--demo");','command.arg("--preview");',1)
            s=s.replace('[arg] if arg == "--live" => {}','[arg] if arg == "--live" => return Err(usage),')
        if 'avatars/' in s:raise ValueError(src.name)
        dest.write_bytes(s.encode())

if __name__=='__main__' and sys.argv[1:]==['prepare']:neutral()

def package():
    binary=Path(os.environ['CARGO_TARGET_DIR'])/target/'bundle'/'summon-desktop.exe'
    entries={n:(root/n).read_bytes() for n in pkg.FILES if n.startswith('src/') or n in (
        'LICENSE','plugins/summon/skills/delegate/SKILL.md',
        'scripts/desktop.cjs','scripts/deepseek-balance.cjs','scripts/read-doc.cjs','scripts/read-document.py','scripts/pi-verify.cjs')}
    entries['src/pi/ProjectBroker.exe']=(root/'src/pi/ProjectBroker.exe').read_bytes()
    entries['licenses/logos.md']=(root/'ui/logos/NOTICE.md').read_bytes()
    entries['Summon.exe']=binary.read_bytes()
    assert entries['Summon.exe'].startswith(b'MZ') and version.encode() in entries['Summon.exe']
    for img in (root/'ui/avatars').glob('*.png'):
        assert img.read_bytes() not in entries['Summon.exe']
    entries['PREVIEW-VERSION']=version.encode()
    entries['Offline-demo.cmd']=b'@echo off\r\n"%~dp0Summon.exe" --demo\r\n'
    for lang in ['zh-CN','en']:
        entries['README.'+lang+'.md']=(root/'desktop'/('PREVIEW.'+lang+'.md')).read_bytes()
    entries['licenses/crates.txt'],entries['licenses/third-party.txt']=pkg.credits(target)
    entries['licenses/rust-library.txt']=pkg.rust_notices()
    entries['licenses/mingw-w64.txt']=(root/'desktop/notices/mingw-w64.txt').read_bytes()
    entries.update(pkg.portable_node(Path(os.environ['SUMMON_NODE_ZIP'])))
    for name,data in entries.items():
        assert not re.search(r'(?i)(avatars|\.log$|\.sqlite|\.env$|clients\.json|project\.json|\.png$|\.jpg$|\.trusted|\.key$)',name),name
        for token in [str(Path.home()),str(root.resolve()),'ui/avatars/']:
            if len(token)<5:continue
            if token.encode() in data or token.encode('utf-16le') in data:raise ValueError('local path in '+name)
        # Rust's SVG attribute table concatenates mask-size, mask-border etc.
        scan=re.sub(rb'mask-(?=size|border|image|composite|type|origin|mode|clip|position)',b'mask:',data) if name=='Summon.exe' else data
        if re.search(rb'(?:sk-[\w-]{32,}|ghp_[\w]{32,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)',scan):raise ValueError('credential pattern in '+name)
    entries['MANIFEST.sha256']=''.join(pkg.digest(data)+'  '+name+'\n' for name,data in sorted(entries.items())).encode()
    archive=out/f'Summon-{version}-windows-x64.zip'
    with zipfile.ZipFile(archive,'w') as z:
        for name,data in sorted(entries.items()):
            z.writestr(zipfile.ZipInfo('Summon/'+name,(2000,1,1,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=8)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None and all(z.read('Summon/'+k)==v for k,v in entries.items())
    checksum=pkg.digest(archive.read_bytes())
    (out/(archive.name+'.sha256')).write_bytes((checksum+'  '+archive.name+'\n').encode())
    print(archive.name,len(entries),checksum)
if __name__=='__main__' and sys.argv[1:]==['package']:package()

if __name__=='__main__' and sys.argv[1:]==['build']:
    neutral()
    paths=[(root.parent,'/workspace'),(Path(os.environ['CARGO_HOME']),'/cargo'),
           (Path(os.environ['RUSTUP_HOME']),'/rustup'),(Path.home(),'/home')]
    os.environ['RUSTFLAGS']=' '.join('--remap-path-prefix='+str(src)+'='+dst for src,dst in paths)
    os.environ['CARGO_TARGET_DIR']=str(out.parent/'preview-target-02')
    subprocess.run(['cargo','build','--locked','--offline','--target',target,'--profile','bundle'],
                   check=True,cwd=stage/'desktop')
    package()
