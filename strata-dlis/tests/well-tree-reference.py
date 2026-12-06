"""Gera uma referência independente da hierarquia DLIS, sem copiar amostras."""
import argparse
import hashlib
import json
from pathlib import Path
from dlisio import dlis

parser = argparse.ArgumentParser()
parser.add_argument("directory", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
files = {}
for path in sorted(args.directory.iterdir()):
    if not path.is_file() or path.suffix.lower() != ".dlis":
        continue
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest in files:
        continue
    with dlis.load(str(path)) as logical_files:
        logical = []
        for lf in logical_files:
            origin = next(iter(lf.origins), None)
            logical.append({
                "well": origin.well_name if origin else None,
                "name": lf.fileheader.id,
                "frames": [{
                    "name": frame.name,
                    "curves": [{"name": channel.name, "unit": channel.units or None}
                               for channel in frame.channels]
                } for frame in lf.frames]
            })
        files[digest] = {"hash": digest, "name": path.name, "logicalFiles": logical}
if not files:
    parser.error("Nenhum arquivo DLIS encontrado.")
args.output.write_text(json.dumps({"format": "strata-well-tree/1", "files": list(files.values())}, ensure_ascii=False),encoding="utf-8")
