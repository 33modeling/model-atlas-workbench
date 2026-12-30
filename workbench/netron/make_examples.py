"""화면의 예제 모델(web/network/examples/)을 만들고, 파이썬으로 센 값을 test/expected.json에 적는다.

    uv venv /tmp/atlas && uv pip install --python /tmp/atlas/bin/python onnx onnxruntime gguf keras scipy h5py ai-edge-litert safetensors
    KERAS_BACKEND=numpy /tmp/atlas/bin/python workbench/netron/make_examples.py
    <torch가 있는 파이썬> workbench/netron/make_examples.py torch

두 번째 줄은 PyTorch 예제만 만들어 앞의 결과에 더한다. 값은 씨앗을 고정해 늘 같다.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / 'web/network/examples'
EXPECTED = HERE / 'test/expected.json'
OUT.mkdir(parents=True, exist_ok=True)
EXPECTED.parent.mkdir(exist_ok=True)
expected = json.loads(EXPECTED.read_text()) if EXPECTED.exists() else {}


def weights(rng, *shape):
    """행 폭에 맞춰 흩어진 정도를 정한 가짜 가중치"""
    return (rng.standard_normal(shape) / math.sqrt(shape[0])).astype(np.float32)


def stats(array):
    array = np.asarray(array, dtype=np.float64)
    return {'min': array.min(), 'max': array.max(), 'mean': array.mean(), 'deviation': array.std(), 'first': array.reshape(-1)[:4].tolist()}


def record(name, layers, tensors, weighted=None, **extra):
    """tensors: 이름 -> (자료형, 모양, 바이트, 학습한 값인지, 배열), weighted: 가중치가 있는 층 수"""
    types = {}
    for kind, shape, size, _, _ in tensors.values():
        types[kind] = types.get(kind, 0) + size
    expected[name] = {
        'layers': layers, 'weighted': weighted, 'tensors': len(tensors),
        'params': int(sum(np.prod(shape, dtype=np.int64) for _, shape, _, learned, _ in tensors.values() if learned)),
        'constants': int(sum(np.prod(shape, dtype=np.int64) for _, shape, _, learned, _ in tensors.values() if not learned)),
        'types': types, 'stats': {key: stats(array) for key, (_, _, _, learned, array) in tensors.items() if learned and array is not None}, **extra,
    }


def make_onnx():
    import onnx
    import onnxruntime
    from onnx import TensorProto, helper, numpy_helper

    kinds = {TensorProto.FLOAT: 'float32', TensorProto.INT64: 'int64'}

    def save(name, nodes, inputs, outputs, constants, text):
        graph = helper.make_graph(nodes, name, inputs, outputs, [numpy_helper.from_array(value, key) for key, value in constants.items()])
        model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 17)], producer_name='model-atlas', ir_version=8)
        model.doc_string = text
        model = onnx.shape_inference.infer_shapes(model, strict_mode=True)
        onnx.checker.check_model(model, full_check=True)
        path = OUT / f'{name}.onnx'
        path.write_bytes(model.SerializeToString())
        session = onnxruntime.InferenceSession(str(path), providers=['CPUExecutionProvider'])
        feed = {item.name: np.ones(item.shape, dtype=np.float32) for item in session.get_inputs()}
        result = session.run(None, feed)[0]
        loaded = onnx.load(str(path))
        record(path.name, len(loaded.graph.node), {
            # 수 하나뿐인 것은 나누는 수 같은 상수다. 학습한 값으로 세지 않는다.
            item.name: (kinds[item.data_type], list(item.dims), len(item.raw_data), item.data_type == TensorProto.FLOAT and len(item.dims) > 0, numpy_helper.to_array(item))
            for item in loaded.graph.initializer
        }, weighted=sum(any(key in constants and constants[key].ndim and constants[key].dtype == np.float32 for key in node.input) for node in loaded.graph.node), output=list(result.shape))

    def attention(heads, width=96, length=5):
        rng = np.random.default_rng(96)
        size = width // heads
        value = lambda name, shape: helper.make_tensor_value_info(name, TensorProto.FLOAT, shape)
        constants = {f'{part}.weight': weights(rng, width, width) for part in ('query', 'key', 'value')}
        constants |= {'heads.shape': np.array([1, length, heads, size], np.int64), 'join.shape': np.array([1, length, width], np.int64), 'scale': np.array(math.sqrt(size), np.float32)}
        nodes = []
        for part, order in (('query', [0, 2, 1, 3]), ('key', [0, 2, 3, 1]), ('value', [0, 2, 1, 3])):
            nodes += [helper.make_node('MatMul', ['x', f'{part}.weight'], [f'{part}_all'], name=part),
                      helper.make_node('Reshape', [f'{part}_all', 'heads.shape'], [f'{part}_split'], name=f'{part}_heads'),
                      helper.make_node('Transpose', [f'{part}_split'], [f'{part}_heads_first'], name=f'{part}_turn', perm=order)]
        nodes += [helper.make_node('MatMul', ['query_heads_first', 'key_heads_first'], ['scores'], name='scores'),
                  helper.make_node('Div', ['scores', 'scale'], ['scaled'], name='scale'),
                  helper.make_node('Softmax', ['scaled'], ['attention'], name='attention', axis=-1),
                  helper.make_node('MatMul', ['attention', 'value_heads_first'], ['mixed'], name='mix'),
                  helper.make_node('Transpose', ['mixed'], ['mixed_turned'], name='mix_turn', perm=[0, 2, 1, 3]),
                  helper.make_node('Reshape', ['mixed_turned', 'join.shape'], ['joined'], name='join'),
                  helper.make_node('Add', ['x', 'joined'], ['y'], name='residual')]
        save(f'attention-{heads}heads', nodes, [value('x', [1, length, width])], [value('y', [1, length, width])], constants, f'width {width}, {heads} heads')

    def feedforward(width=32, inner=128, length=5):
        rng = np.random.default_rng(32)
        value = lambda name, shape: helper.make_tensor_value_info(name, TensorProto.FLOAT, shape)
        constants = {'norm.weight': np.ones(width, np.float32), 'norm.bias': np.zeros(width, np.float32), 'expand.weight': weights(rng, width, inner), 'expand.bias': np.zeros(inner, np.float32),
                     'project.weight': weights(rng, inner, width), 'project.bias': np.zeros(width, np.float32)}
        nodes = [helper.make_node('LayerNormalization', ['x', 'norm.weight', 'norm.bias'], ['normed'], name='norm', axis=-1),
                 helper.make_node('MatMul', ['normed', 'expand.weight'], ['wide'], name='expand'), helper.make_node('Add', ['wide', 'expand.bias'], ['wide_shifted'], name='expand_bias'),
                 helper.make_node('Relu', ['wide_shifted'], ['active'], name='relu'),
                 helper.make_node('MatMul', ['active', 'project.weight'], ['narrow'], name='project'), helper.make_node('Add', ['narrow', 'project.bias'], ['change'], name='project_bias'),
                 helper.make_node('Add', ['x', 'change'], ['y'], name='residual')]
        save('feedforward', nodes, [value('x', [1, length, width])], [value('y', [1, length, width])], constants, f'{width} -> {inner} -> {width}')

    def convolution():
        """정수로 줄인 합성곱. 눈금과 영점은 매개변수로 세지 않고, 32비트 정수로 적은 편향은 센다."""
        rng = np.random.default_rng(8)
        constants = {'x_scale': np.array(0.02, np.float32), 'x_zero': np.array(0, np.int8), 'kernel': rng.integers(-127, 128, (4, 3, 3, 3)).astype(np.int8),
                     'kernel_scale': np.array([0.01, 0.02, 0.03, 0.04], np.float32), 'kernel_zero': np.zeros(4, np.int8), 'y_scale': np.array(0.5, np.float32), 'y_zero': np.array(0, np.int8), 'bias': rng.integers(-999, 1000, 4).astype(np.int32)}
        node = helper.make_node('QLinearConv', ['x', 'x_scale', 'x_zero', 'kernel', 'kernel_scale', 'kernel_zero', 'y_scale', 'y_zero', 'bias'], ['y'], name='convolution')
        graph = helper.make_graph([node], 'convolution-int8', [helper.make_tensor_value_info('x', TensorProto.INT8, [1, 3, 8, 8])], [helper.make_tensor_value_info('y', TensorProto.INT8, [1, 4, 6, 6])], [numpy_helper.from_array(value, key) for key, value in constants.items()])
        model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 17)], producer_name='model-atlas', ir_version=8)
        onnx.checker.check_model(model, full_check=True)
        path = HERE / 'test/convolution-int8.onnx'
        path.write_bytes(model.SerializeToString())
        onnxruntime.InferenceSession(str(path), providers=['CPUExecutionProvider'])
        record(path.name, 1, {key: (str(value.dtype), list(value.shape), value.nbytes, key in ('kernel', 'bias'), value) for key, value in constants.items()}, weighted=1)

    attention(6)
    attention(8)
    feedforward()
    convolution()


def make_tflite():
    import flatbuffers
    from ai_edge_litert import schema_py_generated as tfl
    from ai_edge_litert.interpreter import Interpreter

    def build(name, quantized, width=32, inner=128, length=5):
        rng = np.random.default_rng(32)
        first, second = weights(rng, width, inner).T, weights(rng, inner, width).T
        model = tfl.ModelT()
        model.version = 3
        model.description = b'model-atlas'
        model.buffers = [tfl.BufferT()]
        graph = tfl.SubGraphT()
        graph.name = b'feedforward'
        graph.tensors = []
        table = {}

        def tensor(label, shape, kind, data=None, scale=None):
            item = tfl.TensorT()
            item.name = label.encode()
            item.shape = np.array(shape, np.int32)
            item.type = kind
            item.buffer = 0
            if data is not None:
                holder = tfl.BufferT()
                holder.data = np.frombuffer(data.tobytes(), np.uint8)
                model.buffers.append(holder)
                item.buffer = len(model.buffers) - 1
                table[label] = (item, data)
            if scale is not None:
                item.quantization = tfl.QuantizationParametersT()
                item.quantization.scale = np.array([scale], np.float32)
                item.quantization.zeroPoint = np.array([0], np.int64)
            graph.tensors.append(item)
            return len(graph.tensors) - 1

        flow = tfl.TensorType.INT8 if quantized else tfl.TensorType.FLOAT32
        step = 0.05
        value = lambda label, shape: tensor(label, shape, flow, scale=step if quantized else None)

        def constant(label, array, scale=None):
            if not quantized:
                return tensor(label, array.shape, tfl.TensorType.FLOAT32, array.astype(np.float32))
            if scale is None:
                scale = float(np.abs(array).max() / 127)
                return tensor(label, array.shape, tfl.TensorType.INT8, np.clip(np.round(array / scale), -127, 127).astype(np.int8), scale), scale
            return tensor(label, array.shape, tfl.TensorType.INT32, np.round(array / scale).astype(np.int32), scale)

        shape_in, shape_wide = [length, width], [length, inner]
        x, wide, narrow, out = value('x', shape_in), value('wide', shape_wide), value('change', shape_in), value('y', shape_in)
        if quantized:
            (w1, s1), (w2, s2) = constant('expand/weight', first), constant('project/weight', second)
            b1, b2 = constant('expand/bias', np.zeros(inner), step * s1), constant('project/bias', np.zeros(width), step * s2)
        else:
            w1, w2, b1, b2 = constant('expand/weight', first), constant('project/weight', second), constant('expand/bias', np.zeros(inner)), constant('project/bias', np.zeros(width))

        def operator(code, inputs, outputs, options, kind):
            known = [item.builtinCode for item in model.operatorCodes]
            if code not in known:
                item = tfl.OperatorCodeT()
                item.builtinCode = code
                item.deprecatedBuiltinCode = min(code, 127)
                item.version = 4 if code == tfl.BuiltinOperator.FULLY_CONNECTED else 2 if quantized else 1
                model.operatorCodes.append(item)
                known.append(code)
            entry = tfl.OperatorT()
            entry.opcodeIndex = known.index(code)
            entry.inputs, entry.outputs = np.array(inputs, np.int32), np.array(outputs, np.int32)
            entry.builtinOptions, entry.builtinOptionsType = options, kind
            return entry

        model.operatorCodes = []
        dense = lambda activation: setattr(options := tfl.FullyConnectedOptionsT(), 'fusedActivationFunction', activation) or options
        graph.operators = [
            operator(tfl.BuiltinOperator.FULLY_CONNECTED, [x, w1, b1], [wide], dense(tfl.ActivationFunctionType.RELU), tfl.BuiltinOptions.FullyConnectedOptions),
            operator(tfl.BuiltinOperator.FULLY_CONNECTED, [wide, w2, b2], [narrow], dense(tfl.ActivationFunctionType.NONE), tfl.BuiltinOptions.FullyConnectedOptions),
            operator(tfl.BuiltinOperator.ADD, [x, narrow], [out], tfl.AddOptionsT(), tfl.BuiltinOptions.AddOptions),
        ]
        graph.inputs, graph.outputs = np.array([x], np.int32), np.array([out], np.int32)
        model.subgraphs = [graph]
        builder = flatbuffers.Builder(1024)
        builder.Finish(model.Pack(builder), b'TFL3')
        path = OUT / f'{name}.tflite'
        path.write_bytes(bytes(builder.Output()))
        runner = Interpreter(model_path=str(path))
        runner.allocate_tensors()
        detail = runner.get_input_details()[0]
        runner.set_tensor(detail['index'], np.ones(detail['shape'], detail['dtype']))
        runner.invoke()
        kinds = {tfl.TensorType.FLOAT32: 'float32', tfl.TensorType.INT8: 'int8', tfl.TensorType.INT32: 'int32'}
        record(path.name, len(graph.operators), {label: (kinds[item.type], list(item.shape), data.nbytes, True, data) for label, (item, data) in table.items()}, weighted=2, output=runner.get_output_details()[0]['shape'].tolist())

    build('feedforward-float32', False)
    build('feedforward-int8', True)


def make_safetensors():
    from safetensors import safe_open
    from safetensors.numpy import save_file

    rng = np.random.default_rng(4)
    width, inner, words, blocks = 32, 128, 256, 4
    table = {'model.embed_tokens.weight': weights(rng, words, width)}
    for index in range(blocks):
        table |= {f'model.layers.{index}.self_attn.{part}_proj.weight': weights(rng, width, width) for part in ('q', 'k', 'v', 'o')}
        table |= {f'model.layers.{index}.mlp.up_proj.weight': weights(rng, inner, width), f'model.layers.{index}.mlp.down_proj.weight': weights(rng, width, inner)}
        table |= {f'model.layers.{index}.{part}_layernorm.weight': np.ones(width, np.float32) for part in ('input', 'post_attention')}
    table |= {'model.norm.weight': np.ones(width, np.float32), 'lm_head.weight': weights(rng, words, width)}
    table = {name: value.astype(np.float16) for name, value in table.items()}
    path = OUT / 'tiny-transformer.safetensors'
    save_file(table, path, metadata={'format': 'pt'})
    with safe_open(path, 'numpy') as file:
        loaded = {name: file.get_tensor(name) for name in file.keys()}
    names = {name.rsplit('.', 1)[0] for name in loaded}
    record(path.name, len(names), {name: ('float16', list(value.shape), value.nbytes, True, value) for name, value in loaded.items()}, weighted=len(names))


def make_gguf():
    import gguf

    rng = np.random.default_rng(7)
    width, inner, words, blocks = 64, 128, 128, 2
    path = OUT / 'tiny-llama.gguf'
    writer = gguf.GGUFWriter(str(path), 'llama')
    writer.add_name('tiny llama')
    writer.add_block_count(blocks)
    writer.add_context_length(256)
    writer.add_embedding_length(width)
    writer.add_feed_forward_length(inner)
    writer.add_head_count(4)
    writer.add_head_count_kv(4)
    writer.add_layer_norm_rms_eps(1e-5)
    writer.add_tokenizer_model('llama')
    writer.add_token_list([f'token{index}' for index in range(words)])
    table = {}

    def add(name, value, kind):
        kind = getattr(gguf.GGMLQuantizationType, kind)
        data = gguf.quants.quantize(value, kind) if kind != gguf.GGMLQuantizationType.F32 else value
        writer.add_tensor(name, data, raw_dtype=kind)
        table[name] = (kind.name.lower() if kind != gguf.GGMLQuantizationType.F32 else 'float32', list(value.shape)[::-1], data.nbytes, True, gguf.quants.dequantize(data, kind) if kind != gguf.GGMLQuantizationType.F32 else value)

    add('token_embd.weight', weights(rng, words, width), 'Q8_0')
    for index in range(blocks):
        add(f'blk.{index}.attn_norm.weight', np.ones(width, np.float32), 'F32')
        for part in ('attn_q', 'attn_k', 'attn_v', 'attn_output'):
            add(f'blk.{index}.{part}.weight', weights(rng, width, width), 'Q4_0')
        add(f'blk.{index}.ffn_norm.weight', np.ones(width, np.float32), 'F32')
        add(f'blk.{index}.ffn_gate.weight', weights(rng, inner, width), 'Q4_0')
        add(f'blk.{index}.ffn_down.weight', weights(rng, width, inner), 'Q5_1')
        add(f'blk.{index}.ffn_up.weight', weights(rng, inner, width), 'Q4_0')
    add('output_norm.weight', np.ones(width, np.float32), 'F32')
    add('output.weight', weights(rng, words, width), 'Q8_0')
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    loaded = gguf.GGUFReader(str(path))
    assert {item.name for item in loaded.tensors} == set(table)
    # 질의, 키, 값, 출력은 어텐션 한 층으로 묶인다.
    record(path.name, None, table, weighted=len({name.rsplit('.', 1)[0] for name in table if '.attn_' not in name or 'norm' in name}) + blocks)

    # 층마다 다른 묶음 양자화를 우리 코드가 같은 값으로 되돌리는지 보는 자료: 아무 바이트나 넣고 gguf-py가 되돌린 값을 적는다.
    noise = np.random.default_rng(11)
    cases = {}
    for name in ('Q4_0', 'Q4_1', 'Q5_0', 'Q5_1', 'Q8_0', 'Q2_K', 'Q3_K', 'Q4_K', 'Q5_K', 'Q6_K'):
        kind = getattr(gguf.GGMLQuantizationType, name)
        _, size = gguf.GGML_QUANT_SIZES[kind]
        raw = noise.integers(0, 256, (2, size), np.uint8)
        # 배율 자리에는 너무 크지 않은 반정밀도 수를 넣는다.
        for at in {'Q4_0': [0], 'Q4_1': [0, 2], 'Q5_0': [0], 'Q5_1': [0, 2], 'Q8_0': [0], 'Q2_K': [80, 82], 'Q3_K': [108], 'Q4_K': [0, 2], 'Q5_K': [0, 2], 'Q6_K': [208]}[name]:
            raw[:, at:at + 2] = np.array([[0.0123], [0.5]], np.float16).view(np.uint8).reshape(2, 2)
        values = gguf.quants.dequantize(raw, kind)
        cases[name.lower()] = {'raw': raw.reshape(-1).tobytes().hex(), 'values': [round(float(value), 6) for value in values.reshape(-1)]}
    (EXPECTED.parent / 'quantized.json').write_text(json.dumps(cases, separators=(',', ':')) + '\n')


def make_keras():
    import keras

    keras.utils.set_random_seed(5)
    inputs = keras.Input((5, 32), name='x')
    normed = keras.layers.LayerNormalization(name='norm')(inputs)
    wide = keras.layers.Dense(128, activation='relu', name='expand')(normed)
    narrow = keras.layers.Dense(32, name='project')(wide)
    model = keras.Model(inputs, keras.layers.Add(name='residual')([inputs, narrow]), name='feedforward')
    for path in (OUT / 'feedforward.keras', HERE / 'test/feedforward.h5', HERE / 'test/feedforward.weights.h5'):
        if path.name.endswith('.weights.h5'):
            model.save_weights(path)
        else:
            model.save(path)
        loaded = keras.models.load_model(path) if not path.name.endswith('.weights.h5') else model
        table = {weight.path: (str(weight.dtype), list(weight.shape), int(np.prod(weight.shape)) * 4, True, np.asarray(weight)) for weight in loaded.weights}
        assert sum(int(np.prod(weight.shape)) for weight in loaded.weights) == loaded.count_params()
        # 가중치만 저장한 파일에는 가중치가 있는 층만 남는다.
        layers = [layer for layer in loaded.layers if not isinstance(layer, keras.layers.InputLayer) and (layer.weights or not path.name.endswith('.weights.h5'))]
        record(path.name, len(layers), table, weighted=sum(bool(layer.weights) for layer in layers))


def make_torch():
    import torch

    torch.manual_seed(3)

    class Block(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.norm, self.expand, self.project = torch.nn.LayerNorm(32), torch.nn.Linear(32, 128), torch.nn.Linear(128, 32)

        def forward(self, x):
            return x + self.project(torch.relu(self.expand(self.norm(x))))

    block = Block().eval()
    table = {name: ('float32', list(value.shape), value.numel() * 4, True, value.detach().numpy()) for name, value in block.named_parameters()}
    torch.save(block.state_dict(), OUT / 'feedforward.pt')
    record('feedforward.pt', 3, table, weighted=3)
    torch.jit.save(torch.jit.trace(block, torch.ones(1, 5, 32)), OUT / 'feedforward-traced.pt')
    record('feedforward-traced.pt', None, table, weighted=3)
    # 화면에는 없지만 시험에 쓰는 것: 모듈째 저장한 것, 예전 방식, 묶인 임베딩, 뒤집어 저장한 것, 묶음 셈이 든 것
    chain = torch.nn.Sequential(torch.nn.Conv2d(3, 8, 3), torch.nn.BatchNorm2d(8), torch.nn.ReLU(), torch.nn.Flatten(), torch.nn.Linear(8, 4))
    torch.save(chain, HERE / 'test/sequential.pt')
    record('sequential.pt', len(chain), {name: (str(value.dtype).split('.')[1], list(value.shape), value.numel() * value.element_size(), value.is_floating_point(), value.numpy()) for name, value in chain.state_dict().items()}, weighted=3)
    torch.save(block.state_dict(), HERE / 'test/feedforward-old.pt', _use_new_zipfile_serialization=False)
    record('feedforward-old.pt', 3, table, weighted=3)
    shared = torch.randn(16, 8)
    torch.save({'embed.weight': shared, 'head.weight': shared, 'turned.weight': torch.arange(12.).reshape(3, 4).T, 'steps': torch.tensor(7)}, HERE / 'test/shared.pt')
    record('shared.pt', 4, {'embed.weight': ('float32', [16, 8], 512, True, shared.numpy()), 'turned.weight': ('float32', [4, 3], 48, True, np.arange(12.).reshape(3, 4).T), 'steps': ('int64', [], 8, False, None)}, weighted=3)


if sys.argv[1:] == ['torch']:
    make_torch()
else:
    make_onnx()
    make_tflite()
    make_safetensors()
    make_gguf()
    make_keras()
EXPECTED.write_text(json.dumps(expected, ensure_ascii=False, indent=1) + '\n')
for path in sorted(OUT.iterdir()):
    print(path.name, path.stat().st_size, {key: value for key, value in expected.get(path.name, {}).items() if key in ('layers', 'params', 'constants', 'types')})
