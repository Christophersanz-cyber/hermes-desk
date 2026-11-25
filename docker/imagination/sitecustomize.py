"""Keep a MiniMax H3 job's steps, width, and height on the ComfyUI graph.

The mounted app raises a still under 12 steps to 20. This runs in the
container before that app imports its graph builder and writes the requested
values back onto the sampler and the H3 size node.
"""

from __future__ import annotations

import importlib.abc
import importlib.machinery
import sys


def _as_int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def job_value(params, key):
    if not isinstance(params, dict):
        return None
    if params.get(key) not in (None, ""):
        return params.get(key)
    options = params.get("options")
    if isinstance(options, dict) and options.get(key) not in (None, ""):
        return options.get(key)
    return None


def apply_h3_graph(graph, params):
    if not isinstance(graph, dict):
        return graph
    steps = _as_int(job_value(params, "steps"))
    width = _as_int(job_value(params, "width"))
    height = _as_int(job_value(params, "height"))
    sampler = graph.get("30")
    if steps is not None and steps >= 1 and isinstance(sampler, dict):
        inputs = sampler.get("inputs")
        if isinstance(inputs, dict) and sampler.get("class_type") == "KSampler":
            inputs["steps"] = steps
    cond = graph.get("12")
    if isinstance(cond, dict) and str(cond.get("class_type") or "").startswith("MiniMaxH3"):
        inputs = cond.get("inputs")
        if isinstance(inputs, dict):
            if width is not None and width >= 64:
                inputs["width"] = max(64, (width // 32) * 32)
            if height is not None and height >= 64:
                inputs["height"] = max(64, (height // 32) * 32)
    return graph


def install(module):
    if getattr(module, "_mybot_h3_options", False) or not hasattr(module, "build_h3"):
        return
    original = module.build_h3

    def build_h3(params):
        return apply_h3_graph(original(params), params)

    module.build_h3 = build_h3
    builders = getattr(module, "BUILDERS", None)
    if isinstance(builders, dict):
        builders["h3"] = build_h3
    module._mybot_h3_options = True


class _Loader(importlib.abc.Loader):
    def __init__(self, loader):
        self.loader = loader

    def create_module(self, spec):
        create = getattr(self.loader, "create_module", None)
        return create(spec) if create else None

    def exec_module(self, module):
        self.loader.exec_module(module)
        install(module)


class _Finder(importlib.abc.MetaPathFinder):
    def find_spec(self, fullname, path, target=None):
        if fullname != "graphs":
            return None
        sys.meta_path.remove(self)
        try:
            spec = importlib.machinery.PathFinder.find_spec(fullname, path)
        finally:
            sys.meta_path.insert(0, self)
        if spec is None or spec.loader is None:
            return None
        spec.loader = _Loader(spec.loader)
        return spec


def arm():
    if any(isinstance(finder, _Finder) for finder in sys.meta_path):
        return
    sys.meta_path.insert(0, _Finder())


arm()
