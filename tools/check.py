"""Check the published MSX1 inventory without executing any generated code."""
import json
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parents[1]
challenge = root / 'challenges/msx1'
rows = sorted((challenge/'runs').glob('*/*/run.yaml'))
tracked = subprocess.check_output(['git','ls-files','-z'],cwd=root).decode().split('\0')
for path in filter(None,tracked):
    f = root/path
    assert f.is_file() and not f.is_symlink(), path
    assert not {'bios','rom','node_modules','__pycache__'}.intersection(f.parts), path
    assert f.suffix in {'.js','.mjs','.md','.html','.css','.py','.ts','.yaml','.json','.sha256','.png','.gitignore',''},path
    if f.suffix=='.png':
        assert 'screenshots' in f.parts and f.read_bytes().startswith(b'\x89PNG\r\n\x1a\n'),path
    else:
        text=f.read_text()
        assert '\0' not in text and not re.search(r'[A-Za-z0-9+/]{512}',text),path
        if f.suffix=='.json': json.loads(text)
    if f.suffix=='.md' and 'project' not in f.parts and f.name!='transcript.md':
        for link in re.findall(r'\]\(([^)]+)\)',text):
            if not link.startswith(('https:', 'http:', '#')):
                assert (f.parent/link).exists(),(path,link)
projects=0
for f in rows:
    meta = {k:json.loads(v) for k,v in (s.split(': ',1) for s in f.read_text().splitlines())}
    assert re.fullmatch('[0-9a-f]{64}',meta['session_sha256'])
    assert all((f.parent/n).stat().st_size for n in ['README.md','metrics.json','prompt.md','transcript.md'])
    count = sum(x.is_file() for x in (f.parent/'project').rglob('*'))
    assert count==meta['source_files'],f
    projects+=bool(count)
    assert f.parent.relative_to(challenge).as_posix()+'/' in (challenge/'README.md').read_text()
assert rows
print(len(rows),'records,',projects,'source snapshots,',len(list(challenge.rglob('screenshots/*.png'))),'screenshots')
