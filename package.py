"""Package only build inputs and explicitly named plugin files, reproducibly."""
import gzip
import json
import zipfile
from presets import instruments
import io
from pathlib import Path
import tarfile

dist = Path("dist")
dist.mkdir(exist_ok=True)
bundle = Path("build/Virtual.wclap")
inputs = ["LICENSE","Makefile","README.md","NOTICE.md","package.py","presets.py",".gitignore"]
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
         for name in ["module.wasm","index.html","style.css","editor.js","theme.js","theme.css","library.js","catalog.js","library.css","synth.css","tones.js","tables.js","rack.js","assignments.js","banks.js","zip.js","wavetable.js","wavetable.css"]]
files.extend((name,Path(name).read_bytes()) for name in licenses)
files.append(("licenses/json.txt",Path("vendor/engine/third_party/json/json.h").read_bytes().split(b"*/",1)[0][2:]))
# Only generated instruments are packaged. Never scan a user preset folder.
bank = instruments()
def encode(data):
    return json.dumps(data, separators=(",", ":"), allow_nan=False).encode("utf-8")

module = b"export default " + encode(bank) + b"\n"
(bundle/"bank.js").write_bytes(module)
files.append(("bank.js", module))
with zipfile.ZipFile(dist/"Virtual-Starter.zip", "w") as z:
    def add(name, data):
        info = zipfile.ZipInfo("Virtual Starter/"+name)
        info.external_attr = 0o100644 << 16
        z.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    guide = ["# Virtual Starter", "",
             "Use Import Bank in Virtual to open the ZIP, or extract it and open a .vital file.",
             "The same sounds are available by clicking the preset name in Virtual 0.3.22.", "",
             "Tone opens the filter. Shape moves through the wavetable.",
             "Space adds reverb. Tail extends the release.", "",
             "## Listening guide", ""]
    for index, patch in enumerate(bank):
        guide.append(f"* 0:{4 * index:02d}  **{patch['preset_name']}** ({patch['preset_style']}) — {patch['comments']}")
        add("Presets/"+patch["preset_name"]+".vital", encode(patch))
    add("README.md", ("\n".join(guide) + "\n").encode("utf-8"))
    for path in ["LICENSE", "NOTICE.md", "presets.py"]:
        add(path, Path(path).read_bytes())
archive("Virtual.wclap.tar.gz","Virtual.wclap",files)
archive("Virtual-source.tar.gz","Virtual",[(p,p.read_bytes()) for p in sources])
