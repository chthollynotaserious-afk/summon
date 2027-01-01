"""Packaging-only proof: validate clean input, modified module and unrelated file."""
from pathlib import Path
import json,runpy,shutil,tempfile
base=Path(__file__).resolve().parent.parent
package=runpy.run_path(str(base/'desktop'/'package.py'))
assemble=package['compute_entries']
entries=assemble()
pins=json.loads((base/'desktop'/'compute-files.json').read_text())
assert len(entries)==len(pins)+10
assert 'src/pi/compute/orders.cjs' in entries
assert 'src/pi/compute/plan.cjs' in entries and 'src/pi/demand.cjs' in package['FILES']
assert all(name.startswith('src/pi/compute/') for name in entries)
assert sum(name.endswith('/LICENSE') for name in entries)==7
with tempfile.TemporaryDirectory(prefix='compute-package-') as temp:
    root=Path(temp).resolve()
    for name,b in entries.items():
        f=root/name
        f.parent.mkdir(exist_ok=True,parents=True)
        f.write_bytes(b)
    (root/'src/pi/compute/.env').write_text('test')
    assemble.__globals__['ROOT']=root
    assert assemble()==entries
    file=next(root.rglob('*.wasm'))
    file.write_bytes(b'invalid')
    try:assemble()
    except ValueError as e:assert 'dependency changed' in str(e)
    else:raise RuntimeError('unverified binary was included')
print('PASS',len(entries),'pinned dependencies and source files, unrelated file excluded, mismatch blocked')
