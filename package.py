"""Package only build inputs and explicitly named plugin files, reproducibly."""
import gzip
import io
from pathlib import Path
import tarfile

dist = Path("dist")
dist.mkdir(exist_ok=True)
bundle = Path("build/Virtual.wclap")
inputs = ["LICENSE","Makefile","README.md","NOTICE.md","package.py",".gitignore"]
sources = [Path(name) for name in inputs]
for folder in ["src","vendor","gui","tests"]:
    sources.extend(p for p in sorted(Path(folder).rglob("*")) if p.is_file()
                   and not p.name.startswith(".") and not p.is_symlink())

def archive(name, root, files):
    with (dist/name).open("wb") as raw, gzip.GzipFile(fileobj=raw,mode="wb",filename="",mtime=0) as out:
        with tarfile.open(mode="w|",fileobj=out,format=tarfile.USTAR_FORMAT) as tar:
            for path, data in files:
                info = tarfile.TarInfo(root+"/"+str(path))
                info.size = len(data)
                info.mode = 0o644
                tar.addfile(info,io.BytesIO(data))

licenses = ["LICENSE","NOTICE.md","vendor/clap/LICENSE","vendor/engine/third_party/kissfft/COPYING",
            "vendor/engine/third_party/kissfft/LICENSES/BSD-3-Clause"]
files = [(name,(bundle/"module.wasm" if name=="module.wasm" else Path("gui",name)).read_bytes())
         for name in ["module.wasm","index.html","style.css","editor.js"]]
files.extend((name,Path(name).read_bytes()) for name in licenses)
files.append(("licenses/json.txt",Path("vendor/engine/third_party/json/json.h").read_bytes().split(b"*/",1)[0][2:]))
archive("Virtual.wclap.tar.gz","Virtual.wclap",files)
archive("Virtual-source.tar.gz","Virtual",[(p,p.read_bytes()) for p in sources])
