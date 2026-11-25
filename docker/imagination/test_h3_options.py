import importlib
import importlib.util
import sys
import tempfile
import textwrap
from pathlib import Path

spec = importlib.util.spec_from_file_location("mybot_h3", Path(__file__).resolve().parent / "sitecustomize.py")
sitecustomize = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sitecustomize)


class Module:
    def build_h3(self, params):
        return {
            "30": {"class_type": "KSampler", "inputs": {"steps": 20, "cfg": 1}},
            "12": {
                "class_type": "MiniMaxH3ImageToVideo",
                "inputs": {"width": 960, "height": 544, "length": 5},
            },
        }

    BUILDERS = {}


module = Module()
module.BUILDERS["h3"] = module.build_h3
sitecustomize.install(module)

direct = module.build_h3({"mode": "t2i", "steps": 8, "width": 512, "height": 512})
assert direct["30"]["inputs"]["steps"] == 8
assert direct["12"]["inputs"]["width"] == 512
assert direct["12"]["inputs"]["height"] == 512
assert module.BUILDERS["h3"] is module.build_h3

nested = module.build_h3({"options": {"steps": 8, "width": 513, "height": 512}})
assert nested["30"]["inputs"]["steps"] == 8
assert nested["12"]["inputs"]["width"] == 512
assert nested["12"]["inputs"]["height"] == 512

kept = module.build_h3({"mode": "t2i"})
assert kept["30"]["inputs"]["steps"] == 20
assert kept["12"]["inputs"]["width"] == 960
assert kept["12"]["inputs"]["height"] == 544

top_wins = module.build_h3({"steps": 8, "width": 512, "height": 512, "options": {"steps": 20, "width": 960, "height": 544}})
assert top_wins["30"]["inputs"]["steps"] == 8
assert top_wins["12"]["inputs"]["width"] == 512
assert top_wins["12"]["inputs"]["height"] == 512

with tempfile.TemporaryDirectory() as tmp:
    Path(tmp, "graphs.py").write_text(textwrap.dedent("""
        def build_h3(params):
            return {
                "30": {"class_type": "KSampler", "inputs": {"steps": 20}},
                "12": {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": {"width": 960, "height": 544}},
            }
        BUILDERS = {"h3": build_h3}
    """), encoding="utf-8")
    sys.path.insert(0, tmp)
    graphs = importlib.import_module("graphs")
    hooked = graphs.BUILDERS["h3"]({"options": {"steps": 8, "width": 512, "height": 512}})
    assert hooked["30"]["inputs"]["steps"] == 8, hooked
    assert hooked["12"]["inputs"]["width"] == 512
    assert hooked["12"]["inputs"]["height"] == 512

print("ok")
