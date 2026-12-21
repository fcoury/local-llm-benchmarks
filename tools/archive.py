"""Save a native session outside Git, hash it and render a separate review copy."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from transcript import render

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kind', choices=['Pi', 'DSH', 'Vibe', 'QwenCode'])
    parser.add_argument('session', type=Path, help='Pi or Qwen Code JSONL, DSH Zstandard journal or Vibe journal tar')
    parser.add_argument('private_dir', type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    folder = args.private_dir.expanduser().resolve()
    if any((p / '.git').exists() for p in [folder, *folder.parents]):
        parser.error('Keep the archive outside any Git working tree')
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    if folder.stat().st_mode & 0o077:
        parser.error('Use a private directory (mode 700)')
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        packed = Path(tmp) / 'native.zst'
        with args.session.open('rb', buffering=0) as source, packed.open('wb') as out:
            if source.read(4) == bytes.fromhex('28b52ffd'):
                source.seek(0)
                shutil.copyfileobj(source, out)
            else:
                source.seek(0)
                subprocess.run(['zstd','-qc'], stdin=source, stdout=out, check=True)
        subprocess.run(['zstd','-qt',str(packed)],check=True)
        digest = hashlib.sha256(packed.read_bytes()).hexdigest()
        target = folder / (digest + '.zst')
        if not target.exists():
            os.link(packed, target)
        if target.is_symlink() or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            raise ValueError('Archive does not match digest')
        review = Path(tempfile.mkdtemp(prefix='review-',dir=folder))
        render([target],args.kind,review)
        print('Private archive',target)
        print('Review before copying any text',review)

if __name__ == '__main__':
    main()
