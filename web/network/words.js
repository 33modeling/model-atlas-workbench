// 층 종류, 갈래, 설정 이름의 우리말 풀이. 형식마다 이름이 조금씩 달라 한 뜻에 여러 이름을 적는다.

/** 갈래: 그림에서 쓰는 색과 이름 */
export const TONES = {
  weight: { name: '가중치를 곱하는 층', color: '#2a78d6' },
  attention: { name: '어텐션', color: '#4a3aa7' },
  norm: { name: '정규화', color: '#eda100' },
  active: { name: '활성 함수', color: '#eb6834' },
  pool: { name: '모으기', color: '#1baf7a' },
  shape: { name: '모양 바꾸기', color: '#a7b4ae' },
  math: { name: '계산', color: '#5f7269' },
  other: { name: '그 밖의 층', color: '#5f7269' },
  port: { name: '입력, 출력', color: '#185f54' },
  group: { name: '이름 묶음', color: '#5f7269' },
};

const KINDS = [
  ['weight', '합성곱', 'conv conv1d conv2d conv3d convolution convolution2d qlinearconv convinteger fusedconv convbnact', '작은 필터를 옮겨 가며 같은 가중치로 곱하고 더해, 가까운 값끼리의 무늬를 찾습니다.'],
  ['weight', '깊이별 합성곱', 'depthwiseconv2d depthwiseconv depthwiseconvolution', '채널마다 필터를 따로 써서 가중치 수를 줄인 합성곱입니다.'],
  ['weight', '분리 합성곱', 'separableconv2d separableconv1d', '채널마다 따로 훑은 뒤 1×1 필터로 섞어 가중치 수를 줄인 합성곱입니다.'],
  ['weight', '전치 합성곱', 'convtranspose convtranspose1d convtranspose2d convtranspose3d transposeconv conv2dtranspose deconvolution', '값 하나를 필터 크기로 펼쳐 더해 그림을 키웁니다.'],
  ['weight', '전결합층', 'gemm fullyconnected dense linear innerproduct dynamicquantizelinearlayer addmm', '입력 전체에 가중치 행렬을 곱하고 편향을 더합니다.'],
  ['math', '행렬 곱', 'matmul mulmat batchmatmul bmm matmulinteger qlinearmatmul mm matmulnbits fusedmatmul dot', '앞 행렬의 행과 뒤 행렬의 열을 곱해 더합니다. 뒤쪽이 가중치면 전결합층과 같은 일을 합니다.'],
  ['weight', '임베딩', 'embedding embeddinglookup embeddingbag embed tokenembedding', '번호(낱말, 토큰)마다 정해 둔 숫자 묶음을 찾아 꺼냅니다.'],
  ['attention', '어텐션', 'attention multiheadattention scaleddotproductattention groupqueryattention groupedqueryattention selfattention multiqueryattention qattention latentattention slidingwindowattention', '위치마다 다른 위치를 얼마나 볼지 비율을 구해, 그 비율대로 값을 섞습니다.'],
  ['attention', '회전 위치 인코딩', 'rotaryembedding rope rotarypositionembedding', '위치에 따라 숫자 쌍을 다른 각도로 돌려 순서를 알려 줍니다.'],
  ['weight', '장단기 기억 순환층', 'lstm lstmcell unidirectionalsequencelstm bidirectionalsequencelstm', '앞 순서의 기억을 문으로 남기거나 지우며 다음 순서로 넘깁니다.'],
  ['weight', '게이트 순환층', 'gru grucell', '문 두 개로 앞 순서의 기억을 얼마나 이어 갈지 정합니다.'],
  ['weight', '순환층', 'rnn simplernn rnncell', '앞 순서의 결과를 다음 순서의 입력에 더해 이어서 계산합니다.'],
  ['weight', '전문가 섞기', 'moe mixtureofexperts sparsemoe', '여러 층 가운데 입력에 맞는 몇 개만 골라 계산합니다.'],
  ['weight', '피드포워드', 'feedforward mlp ffn', '폭을 늘렸다가 다시 줄이는 두 단계 전결합층입니다.'],

  ['norm', '배치 정규화', 'batchnormalization batchnorm batchnorm1d batchnorm2d batchnorm3d syncbatchnorm', '채널마다 묶음(배치)의 평균과 분산으로 값의 크기를 고릅니다. 학습이 끝난 뒤에는 저장해 둔 평균과 분산을 씁니다.'],
  ['norm', '층 정규화', 'layernormalization layernorm norm', '자료 하나 안에서 평균을 0, 분산을 1로 맞춘 뒤 배율과 이동을 곱하고 더합니다.'],
  ['norm', 'RMS 정규화', 'rmsnorm rmsnormalization simplifiedlayernormalization skipsimplifiedlayernormalization', '평균은 빼지 않고 크기만 고르게 맞춘 뒤 배율을 곱합니다.'],
  ['norm', '묶음 정규화', 'groupnormalization groupnorm', '채널을 몇 묶음으로 나눠 묶음마다 값의 크기를 고릅니다.'],
  ['norm', '낱장 정규화', 'instancenormalization instancenorm instancenorm1d instancenorm2d', '그림 한 장, 채널 하나마다 값의 크기를 고릅니다.'],
  ['norm', 'L2 정규화', 'l2normalization lpnormalization normalize unitnormalization', '벡터의 길이가 1이 되도록 나눕니다.'],
  ['norm', '이웃 채널 정규화', 'lrn localresponsenormalization', '가까운 채널의 값이 크면 자기 값을 줄입니다.'],

  ['active', 'ReLU', 'relu relu6 relun1to1', '음수는 0으로 만들고 양수는 그대로 둡니다. ReLU6은 6에서 자릅니다.'],
  ['active', '새는 ReLU', 'leakyrelu prelu rrelu', '음수를 0으로 만들지 않고 작은 배율만 곱해 남깁니다.'],
  ['active', 'GELU', 'gelu fastgelu quickgelu', '0 근처를 부드럽게 꺾은 ReLU입니다. 트랜스포머에서 자주 씁니다.'],
  ['active', 'SiLU(Swish)', 'silu swish hardswish hardsilu mish', '값에 0과 1 사이의 비율을 곱해 음수 쪽을 부드럽게 줄입니다.'],
  ['active', 'ELU', 'elu selu celu', '음수 쪽을 지수 곡선으로 부드럽게 눌러 줍니다.'],
  ['active', '시그모이드', 'sigmoid logistic hardsigmoid', '값을 0과 1 사이로 눌러 비율처럼 만듭니다.'],
  ['active', '쌍곡탄젠트', 'tanh hardtanh', '값을 -1과 1 사이로 누릅니다.'],
  ['active', '소프트맥스', 'softmax logsoftmax softmin', '값 여러 개를 모두 더해 1이 되는 비율로 바꿉니다. 로그를 붙인 것은 그 비율의 로그입니다.'],
  ['active', '소프트플러스', 'softplus softsign', '0 근처를 부드럽게 이은 활성 함수입니다.'],
  ['active', '활성 함수', 'activation', '값마다 정해진 곡선을 지나게 합니다.'],
  ['active', '드롭아웃', 'dropout dropout1d dropout2d spatialdropout1d spatialdropout2d gaussiandropout alphadropout', '학습할 때만 값 일부를 0으로 만듭니다. 쓸 때는 그대로 지나갑니다.'],

  ['pool', '최댓값 풀링', 'maxpool maxpool1d maxpool2d maxpool3d maxpooling1d maxpooling2d maxpooling3d adaptivemaxpool2d', '좁은 구역에서 가장 큰 값만 남겨 크기를 줄입니다.'],
  ['pool', '평균 풀링', 'averagepool averagepool2d avgpool avgpool1d avgpool2d averagepooling1d averagepooling2d adaptiveavgpool1d adaptiveavgpool2d', '좁은 구역의 평균을 내어 크기를 줄입니다.'],
  ['pool', '전체 풀링', 'globalaveragepool globalmaxpool globalaveragepooling1d globalaveragepooling2d globalmaxpooling1d globalmaxpooling2d', '채널마다 그림 전체를 수 하나로 줄입니다.'],
  ['pool', '평균 모으기', 'reducemean mean avg', '정한 축을 따라 평균을 냅니다.'],
  ['pool', '합 모으기', 'reducesum sum reducesumsquare cumsum', '정한 축을 따라 더합니다.'],
  ['pool', '최댓값, 최솟값 모으기', 'reducemax reducemin amax amin argmax argmin topk reduceprod reducel1 reducel2 norm2', '정한 축을 따라 가장 크거나 작은 값, 또는 그 자리 번호를 고릅니다.'],

  ['shape', '모양 바꾸기', 'reshape view unsafeview', '값의 순서는 그대로 두고 줄과 칸의 나눔만 바꿉니다.'],
  ['shape', '축 바꾸기', 'transpose permute swapaxes movedim', '축의 순서를 바꿉니다. 행과 열을 맞바꾸는 것도 여기에 듭니다.'],
  ['shape', '한 줄로 펴기', 'flatten ravel', '여러 축을 한 줄로 이어 붙입니다.'],
  ['shape', '빈 축 빼기, 넣기', 'squeeze unsqueeze expanddims', '크기가 1인 축을 없애거나 넣습니다.'],
  ['shape', '이어 붙이기', 'concat concatenate concatenation cat pack stack', '여러 값을 한 축을 따라 이어 붙입니다.'],
  ['shape', '나누기(축)', 'split splitv chunk unpack unbind unstack', '한 축을 따라 여러 조각으로 나눕니다.'],
  ['shape', '잘라 내기', 'slice stridedslice narrow crop cropping2d dynamicslice', '정한 구간만 꺼냅니다.'],
  ['shape', '골라 꺼내기', 'gather gatherelements gathernd indexselect take select index getitem', '번호로 적힌 자리의 값만 꺼냅니다.'],
  ['shape', '골라 넣기', 'scatter scatternd scatterelements indexput', '번호로 적힌 자리에 값을 넣습니다.'],
  ['shape', '늘려 채우기', 'expand tile repeat broadcastto repeatvector', '같은 값을 되풀이해 모양을 키웁니다.'],
  ['shape', '가장자리 채우기', 'pad padv2 zeropadding1d zeropadding2d mirrorpad reflectionpad2d', '가장자리에 0이나 이웃 값을 덧댑니다.'],
  ['shape', '크기 바꾸기(그림)', 'resize upsample upsampling2d upsamplenearest2d upsamplebilinear2d interpolate resizebilinear resizenearestneighbor', '이웃 값을 베끼거나 섞어 그림의 크기를 바꿉니다.'],
  ['shape', '채널과 자리 바꾸기', 'depthtospace spacetodepth pixelshuffle pixelunshuffle', '채널에 쌓인 값을 가로세로로 펴거나 그 반대로 합니다.'],
  ['shape', '모양 읽기', 'shape size', '값이 아니라 모양을 숫자로 꺼냅니다.'],
  ['shape', '그대로 넘기기', 'identity noop contiguous clone detach', '값을 바꾸지 않고 넘깁니다.'],
  ['shape', '자료형 바꾸기', 'cast castlike to type', '값을 다른 자료형으로 바꿉니다.'],
  ['shape', '상수', 'constant constantofshape fill zeros ones full range arange', '파일에 적힌 값이나 정해진 규칙의 값을 내놓습니다.'],

  ['math', '더하기', 'add addv2 residual', '같은 자리의 값끼리 더합니다. 앞의 값을 건너뛰어 더하면 잔차 연결입니다.'],
  ['math', '빼기', 'sub subtract', '같은 자리의 값끼리 뺍니다.'],
  ['math', '곱하기', 'mul multiply', '같은 자리의 값끼리 곱합니다.'],
  ['math', '나누기', 'div divide realdiv', '같은 자리의 값끼리 나눕니다.'],
  ['math', '거듭제곱, 제곱근', 'pow sqrt square rsqrt exp log log1p reciprocal', '값마다 거듭제곱, 제곱근, 지수, 로그를 구합니다.'],
  ['math', '부호, 절댓값', 'abs neg sign', '값마다 부호를 바꾸거나 떼어 냅니다.'],
  ['math', '반올림, 자르기', 'floor ceil round clip clamp minimum maximum min max', '값을 정수로 맞추거나 정한 범위 안으로 자릅니다.'],
  ['math', '삼각 함수', 'sin cos tan atan erf', '값마다 정해진 수학 함수를 계산합니다.'],
  ['math', '합의 규칙', 'einsum', '글자로 적은 축 규칙대로 곱하고 더합니다.'],
  ['math', '조건으로 고르기', 'where select2 maskedfill equal greater less greaterorequal lessorequal and or not isnan nonzero', '조건을 견주어 참과 거짓에 따라 값을 고릅니다.'],
  ['math', '한쪽 삼각형 남기기', 'trilu tril triu', '행렬의 위쪽이나 아래쪽만 남깁니다. 뒤 낱말을 가리는 데 씁니다.'],

  ['other', '양자화', 'quantizelinear quantize dynamicquantizelinear fakequant quantizepertensor', '실수를 배율로 나눠 작은 정수로 바꿉니다.'],
  ['other', '되돌리기(양자화)', 'dequantizelinear dequantize', '작은 정수에 배율을 곱해 실수로 되돌립니다.'],
  ['other', '조건, 되풀이', 'if loop scan while call', '안에 든 그림을 조건에 따라 고르거나 되풀이합니다.'],
  ['other', '겹친 상자 지우기', 'nonmaxsuppression nms tflitedetectionpostprocess', '많이 겹친 상자 가운데 점수가 높은 것만 남깁니다.'],
  ['other', '토큰 나누기', 'tokenizer', '글을 토큰 번호로 바꾸고, 번호를 다시 글로 바꿉니다. 파일에 낱말 목록이 들어 있습니다.'],
  ['other', '모델 묶음', 'sequential functional model moduledict modulelist', '여러 층을 차례로 묶은 것입니다.'],
];

const plain = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, '');
const NAMES = new Map();
for (const [tone, name, names, text] of KINDS) for (const key of names.split(' ')) if (!NAMES.has(key)) NAMES.set(key, { tone, name, text });

const CATEGORY = { Layer: 'weight', Attention: 'attention', Normalization: 'norm', Activation: 'active', Dropout: 'active', Pool: 'pool', Shape: 'shape', Transform: 'shape', Tensor: 'shape', Data: 'shape', Quantization: 'other' };

// 층 종류가 적혀 있지 않은 파일(safetensors, PyTorch의 가중치만 든 파일)은 이름과 모양으로 짐작한다.
const GUESSES = [
  [/(layer_?norm|rms_?norm|(^|[._])ln_?\w*$|norm\d*$|_norm$)/i, '정규화 층'],
  [/(embed|wte|wpe|tok_embeddings)/i, '임베딩'],
  [/(q_proj|k_proj|v_proj|o_proj|query|key|value|attn|attention)/i, '어텐션에 쓰는 전결합층'],
  [/(lm_head|classifier|head$)/i, '마지막에 답을 고르는 전결합층'],
  [/(up_proj|down_proj|gate_proj|mlp|ffn|feed_forward|fc\d*$|linear|dense|proj)/i, '전결합층'],
];

/** 층 하나의 우리말 이름, 풀이, 갈래. 짐작한 것이면 guess가 참이다. */
export function wordOf(layer, view) {
  const known = NAMES.get(plain(layer.type));
  if (known) {
    const { tone } = known;
    // 뒤쪽이 가중치인 행렬 곱은 전결합층처럼 가중치를 곱한다.
    return { ...known, tone: known.name === '행렬 곱' && layer.params ? 'weight' : tone, guess: false };
  }
  const shapes = layer.tensors.map((index) => view.tensors[index].shape);
  if (layer.type === 'Module' || layer.type === 'Weights') {
    const found = GUESSES.find(([pattern]) => pattern.test(layer.name));
    const deep = shapes.some((shape) => shape.length === 4 || shape.length === 5);
    const name = deep ? '합성곱' : found?.[1] ?? (shapes.some((shape) => shape.length === 2) ? '전결합층이나 임베딩' : '');
    const tone = /정규화/.test(name) ? 'norm' : /어텐션/.test(name) ? 'attention' : name ? 'weight' : 'other';
    return { tone, name, text: `이 파일에는 층의 이름과 값만 있고 어떤 계산을 하는지는 적혀 있지 않습니다.${name ? ' 종류는 이름과 모양을 보고 짐작했습니다.' : ''}`, guess: !!name };
  }
  return { tone: CATEGORY[layer.category] ?? (layer.params ? 'weight' : 'other'), name: '', text: '', guess: false };
}

const SETTINGS = {
  kernelshape: '필터 크기', kernelsize: '필터 크기', strides: '옮기는 간격', stride: '옮기는 간격', strideh: '세로로 옮기는 간격', stridew: '가로로 옮기는 간격', pads: '가장자리 채움', padding: '가장자리 채움', paddingmode: '가장자리를 채우는 방식', autopad: '가장자리 자동 채움', dilations: '필터 틈', dilation: '필터 틈', dilationrate: '필터 틈',
  group: '채널 묶음 수', groups: '채널 묶음 수', axis: '축', axes: '축', perm: '축 순서', dims: '축', dim: '축', epsilon: '0으로 나누지 않게 더하는 작은 수', eps: '0으로 나누지 않게 더하는 작은 수',
  units: '내보내는 폭', outfeatures: '내보내는 폭', infeatures: '받는 폭', inchannels: '받는 채널 수', outchannels: '내보내는 채널 수', filters: '내보내는 채널 수', numfeatures: '채널 수', normalizedshape: '정규화하는 축의 크기',
  activation: '활성 함수', fusedactivationfunction: '이어 붙은 활성 함수', recurrentactivation: '문에 쓰는 활성 함수', usebias: '편향 사용', bias: '편향 사용', headcount: '헤드 수', headcountkv: '키와 값의 헤드 수', numheads: '헤드 수', embeddim: '임베딩 폭', keydim: '헤드 하나의 폭',
  keepdims: '줄인 축 남기기', alpha: '배율 α', beta: '배율 β', gamma: '배율 γ', transa: '앞 행렬 뒤집기', transb: '뒤 행렬 뒤집기', to: '바꿀 자료형', mode: '방식', rate: '0으로 만드는 비율', p: '0으로 만드는 비율', ratio: '0으로 만드는 비율', momentum: '평균을 이어 가는 비율',
  hiddensize: '기억하는 폭', inputsize: '받는 폭', numlayers: '겹친 층 수', bidirectional: '양쪽 방향', batchfirst: '배치 축이 맨 앞', direction: '방향', center: '이동 값 사용', scale: '배율 사용', affine: '배율과 이동 사용', trackrunningstats: '평균과 분산 저장', trainable: '학습에 쓰임', training: '학습 상태', inplace: '제자리에서 계산', transposed: '전치 합성곱', outputpadding: '출력 가장자리 채움',
  startdim: '펴기 시작하는 축', enddim: '펴기 끝나는 축', dtype: '자료형', name: '이름', model: '방식', tokens: '토큰 목록', merges: '이어 붙이는 규칙', scores: '토큰 점수', tokentype: '토큰 종류', bostokenid: '글 시작 토큰 번호', eostokenid: '글 끝 토큰 번호', paddingtokenid: '빈칸 토큰 번호', unknowntokenid: '모르는 토큰 번호',
  value: '값', shape: '모양', seed: '난수 씨앗', numembeddings: '번호의 수', embeddingdim: '벡터 폭', inputdim: '번호의 수', outputdim: '벡터 폭', maskzero: '0번을 빈칸으로 보기', targetshape: '바꿀 모양', layout: '축 배치', dataformat: '축 배치',
  blockcount: '블록 수', contextlength: '한 번에 보는 토큰 수', embeddinglength: '임베딩 폭', feedforwardlength: '피드포워드 폭', attentionheadcount: '어텐션 헤드 수', attentionheadcountkv: '키와 값의 헤드 수', attentionlayernormrmsepsilon: 'RMS 정규화의 작은 수', attentionlayernormepsilon: '층 정규화의 작은 수', attentionkeylength: '키의 폭', attentionvaluelength: '값의 폭',
  ropefreqbase: '회전 위치 인코딩의 기준 수', ropedimensioncount: '회전하는 폭', ropescalingfactor: '문맥을 늘린 배율', vocabsize: '낱말 수', expertcount: '전문가 수', expertusedcount: '한 번에 쓰는 전문가 수',
  generalname: '모델 이름', generalarchitecture: '구조 이름', generalfiletype: '양자화 방식 번호', generalauthor: '만든 이', generallicense: '라이선스', generaldescription: '설명', generalquantizationversion: '양자화 규격 번호', generalsizelabel: '크기 표시', generaltype: '종류', generalbasename: '바탕 이름', author: '만든 이', license: '라이선스', description: '설명', format: '저장한 도구', company: '만든 곳',
};
/** 설정 이름의 풀이. 모르면 빈 글자 */
export const settingOf = (name) => SETTINGS[plain(name)] ?? SETTINGS[plain(String(name).split('.').pop())] ?? '';

const INPUTS = { a: '앞 값', b: '뒤 값', x: '입력', input: '입력', inputs: '입력', data: '입력', self: '입력', other: '더할 값', w: '가중치', weight: '가중치', weights: '가중치', kernel: '가중치', filter: '가중치', bias: '편향', scale: '배율', gamma: '배율', beta: '이동', y: '출력', output: '출력', out: '출력', shape: '바꿀 모양', indices: '자리 번호', axes: '축', runningmean: '저장한 평균', runningvar: '저장한 분산', mean: '저장한 평균', var: '저장한 분산', numbatchestracked: '본 묶음 수', recurrentkernel: '순환 가중치', embeddings: '임베딩 표', query: '질의', key: '키', value: '값' };
export const inputOf = (name) => INPUTS[plain(name)] ?? '';

const TYPE_NAMES = { float64: '64비트 실수', float32: '32비트 실수', float16: '16비트 실수', bfloat16: '16비트 실수(bfloat16)', int64: '64비트 정수', int32: '32비트 정수', int16: '16비트 정수', int8: '8비트 정수', uint8: '부호 없는 8비트 정수', int4: '4비트 정수', uint4: '부호 없는 4비트 정수', boolean: '참, 거짓', string: '글자' };
export const typeName = (type) => TYPE_NAMES[type] ?? (/^q(\d)_/.test(type) ? `${/^q(\d)_/.exec(type)[1]}비트 묶음 양자화` : '');

export const KNOWN = NAMES;
