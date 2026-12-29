"""Splits the voice model into small graphs plus a map of where the weights sit in the original files.

Loading graph and weights separately lets the weights go straight to the GPU, which cuts the
memory needed to start the voice enough for a phone. Weights are not included in the output.

pip install onnx onnxconverter-common numpy
python tools/make-voice-graphs.py <folder with the original .onnx files> public/voice
"""
import json, sys
import numpy as np
import onnx
from onnx import TensorProto as T, numpy_helper
from onnxconverter_common import float16

SRC, OUT = sys.argv[1:3]


def external(t, offset, length):
    t.ClearField('raw_data')
    t.ClearField('int32_data')
    t.data_location = T.EXTERNAL
    for k, v in (('location', 'w'), ('offset', offset), ('length', length)):
        e = t.external_data.add()
        e.key, e.value = k, str(v)


for name in ('vector_estimator', 'vocoder'):
    path = f'{SRC}/{name}.onnx'
    raw = open(path, 'rb').read()
    model = onnx.load(path)
    where, pos = {}, 0
    for t in model.graph.initializer:
        if t.data_type == T.FLOAT and len(t.raw_data) >= 1024:
            at = raw.find(t.raw_data, pos)
            if at < 0:
                at = raw.find(t.raw_data)
            assert at >= 0
            where[t.name] = (at, len(t.raw_data))
            pos = at + len(t.raw_data)

    half = float16.convert_float_to_float16(onnx.load(path), keep_io_types=True)
    # The converter leaves the model's own "cast to float" steps alone; they must follow suit.
    casts = {n.name for n in model.graph.node if n.op_type == 'Cast' and any(a.name == 'to' and a.i == T.FLOAT for a in n.attribute)}
    for n in half.graph.node:
        if n.name in casts:
            for a in n.attribute:
                if a.name == 'to':
                    a.i = T.FLOAT16

    size, table = 0, []
    for t in half.graph.initializer:
        if t.name in where:
            at, length = where[t.name]
            assert t.data_type == T.FLOAT16 and numpy_helper.to_array(t).astype(np.float16).nbytes == length // 2
            external(t, size, length // 2)
            table.append([at, length // 4, size])
            size += (length // 2 + 15) // 16 * 16
    for t in model.graph.initializer:
        if t.name in where:
            external(t, *where[t.name])
    onnx.save(model, f'{OUT}/{name}.f32.onnx')
    onnx.save(half, f'{OUT}/{name}.f16.onnx')
    json.dump({'size': size, 'map': table}, open(f'{OUT}/{name}.map.json', 'w'))
