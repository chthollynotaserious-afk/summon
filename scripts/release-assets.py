"""Transfer already reviewed public desktop assets to a GitHub Release draft.

The local stage uses content-addressed blobs in the same repository. It does
not add binaries to branch history, create refs or upload private files.
Only the owner can run the manual workflow. Never publish, replace an asset,
mutate a tag or execute any file from a batch.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = 'chthollynotaserious-afk/summon'
API = 'repos/' + REPO + '/'
NAMES = {
    'Summon-linux-x64.zip', 'Summon-windows-x64.zip', 'Summon-windows-x64-portable.zip',
    'RELEASE-NOTES.zh-CN.md', 'RELEASE-NOTES.en.md', 'SHA256SUMS'
}
MAX_SIZE = 96 * 1024 * 1024


def require(ok):
    if not ok:
        raise ValueError('release verification failed')


def digest(value):
    return hashlib.sha256(value).hexdigest()


def run(*args, data=None):
    return subprocess.check_output(['gh', *args], input=data, timeout=180)


def read(route):
    return json.loads(run('api', API + route))


def sha(value, size=40):
    require(isinstance(value, str) and re.fullmatch('[0-9a-f]{' + str(size) + '}', value))
    return value


def store(data):
    import base64
    # No working tree or branch is updated.
    body = json.dumps(dict(encoding='base64', content=base64.b64encode(data).decode())).encode()
    return sha(json.loads(run('api', API + 'git/blobs', '--method', 'POST', '--input', '-', data=body))['sha'])


def retrieve(oid):
    return run('api', '-H', 'Accept: application/vnd.github.raw+json', API + 'git/blobs/' + sha(oid))


def draft(info):
    rid = info['release']
    require(type(rid) is int and rid > 0)
    row = read('releases/' + str(rid))
    require(row['draft'] is True and row['author']['login'] == REPO.split('/')[0] and
            row['tag_name'] == info['tag'] and row['prerelease'] is ('-rc.' in info['tag']))
    return row


def validate(info):
    tag = info['tag']
    require(re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?', tag))
    commit = read('commits/' + tag)
    target = sha(info['commit'])
    require(commit['sha'] == target and commit['commit']['verification']['verified'] is True and
            commit['committer']['login'] == 'web-flow' and len(commit['parents']) == 2)
    require(read('compare/' + target + '...main?per_page=1')['merge_base_commit']['sha'] == target)
    runs = read('actions/workflows/test.yml/runs?event=push&head_sha=' + target + '&per_page=5')
    require(any(r['conclusion'] == 'success' and r['head_sha'] == target and
                r['head_branch'] == 'main' and r['event'] == 'push' for r in runs['workflow_runs']))
    assets = info['assets']
    require(set(assets) in (NAMES, NAMES | {'desktop-update.json'}))
    for name, item in assets.items():
        require(type(item['size']) is int and 0 < item['size'] <= MAX_SIZE)
        sha(item['sha256'], 64)
    if 'desktop-update.json' in assets:
        trailers = commit['commit']['message'].splitlines()
        require('Summon-Desktop-Tag: ' + tag in trailers and
                'Summon-Desktop-SHA256: ' + assets['desktop-update.json']['sha256'] in trailers)
    return draft(info)


def stage(folder, tag, commit, rid):
    folder = Path(folder).resolve(strict=True)
    files = {}
    for file in folder.iterdir():
        require(file.name in NAMES | {'desktop-update.json'} and file.is_file() and
                not file.is_symlink() and file.stat().st_nlink == 1 and file.stat().st_size <= MAX_SIZE)
        files[file.name] = file.read_bytes()
    assets = {name: dict(sha256=digest(data), size=len(data)) for name, data in files.items()}
    info = dict(assets=assets, tag=tag, commit=commit, release=int(rid))
    validate(info)
    expected = [item['sha256'] + '  ' + name for name, item in assets.items() if name != 'SHA256SUMS']
    require(sorted(files['SHA256SUMS'].decode().splitlines()) == sorted(expected))
    for name, data in files.items():
        assets[name]['blob'] = store(data)
    body = json.dumps(info, sort_keys=True).encode()
    print('gh workflow run desktop-assets.yml --ref main -f object=' + store(body) + ' -f batch=' + digest(body))


def attach(oid, checksum):
    require(os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('GITHUB_REPOSITORY') == REPO)
    body = retrieve(oid)
    require(len(body) <= 8192 and digest(body) == sha(checksum, 64))
    info = json.loads(body)
    row = validate(info)
    require(all(asset['name'] in info['assets'] for asset in row['assets']))
    with tempfile.TemporaryDirectory() as tmp:
        for name, item in info['assets'].items():
            data = retrieve(item['blob'])
            require(digest(data) == item['sha256'] and len(data) == item['size'])
            (Path(tmp) / name).write_bytes(data)
        for name, item in info['assets'].items():
            row = draft(info)
            if not any(a['name'] == name for a in row['assets']):
                run('release', 'upload', info['tag'], str(Path(tmp) / name), '--repo', REPO)
            matches = [a for a in draft(info)['assets'] if a['name'] == name]
            require(len(matches) == 1 and matches[0]['digest'] == 'sha256:' + item['sha256'] and
                    matches[0]['size'] == item['size'] and matches[0]['state'] == 'uploaded')
            print('Verified', name, item['sha256'])


if __name__ == '__main__':
    {'stage': stage, 'attach': attach}[sys.argv[1]](*sys.argv[2:])
