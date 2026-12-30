// 해 볼 과제. 답은 예제 모델을 실제로 열어 센 값이다(workbench/netron/test/tasks.test.mjs가 다시 센다).
const KEY = 'model-atlas-network-tasks';

const whole = (text) => Number(String(text).replace(/[,\s개]/g, ''));
const size = (text) => String(text).toLowerCase().replace(/\s/g, '').replace(/[x*×,]/g, '×');

export const TASKS = [
  {
    id: 'heads', title: '헤드를 늘리면 가중치도 늘까', files: ['attention-6heads.onnx', 'attention-8heads.onnx'],
    text: '폭이 96인 어텐션을 헤드 6개와 8개로 만들었습니다. 두 모델을 견주고, 헤드가 8개인 모델에서 질의, 키, 값 가중치를 모두 더한 수를 적으세요.',
    label: '가중치 수', answer: 27648, check: (text) => whole(text) === 27648,
    hint: '‘다른 모델과 견주기’의 매개변수 줄을 보세요. 헤드 하나의 폭이 아니라 전체 폭 96으로 행렬 세 개를 만듭니다.',
    reason: '세 행렬이 모두 96×96이라 3 × 96² = 27,648개이고, 헤드가 6개여도 같습니다. 달라지는 것은 나눈 뒤의 모양입니다. 헤드 하나의 폭이 16에서 12로 줄어 1×5×6×16이 1×5×8×12가 됩니다.',
  },
  {
    id: 'residual', title: '잔차로 더하기 직전의 모양', files: ['feedforward.onnx'], look: 'project',
    text: '토큰 5개, 폭 32인 값을 128까지 늘렸다가 되돌려 처음 값에 더합니다. 되돌리는 행렬 곱 project의 가중치 모양을 적으세요. (예: 3×4)',
    label: '가중치 모양', answer: '128×32', check: (text) => size(text) === '128×32',
    hint: '그림에서 이름이 project인 MatMul을 누르고 ‘가지고 있는 값’을 보세요. 앞 축은 받는 폭, 뒤 축은 내보내는 폭입니다.',
    reason: '받는 폭 128, 내보내는 폭 32라서 128×32입니다. 나온 값은 1×5×32로 처음 값과 모양이 같아 residual에서 같은 자리끼리 더할 수 있습니다. 토큰 5개가 같은 행렬을 함께 씁니다.',
  },
  {
    id: 'bits', title: '8비트로 줄이면 몇 배 작아질까', files: ['feedforward-float32.tflite', 'feedforward-int8.tflite'],
    text: '같은 피드포워드를 32비트 실수와 8비트 정수로 저장했습니다. 가중치 용량이 몇 배 작아졌는지 소수 첫째 자리까지 적으세요.',
    label: '몇 배', answer: 3.8, check: (text) => Math.abs(Number(String(text).replace(/배|\s/g, '').replace(',', '.')) - 33408 / 8832) <= 0.05,
    hint: '두 모델의 ‘가중치 용량’을 나누세요. 자료형별 용량에 int8 말고 무엇이 더 있는지도 보세요.',
    reason: '33,408바이트가 8,832바이트로 줄어 약 3.8배입니다. 가중치는 4바이트에서 1바이트로 정확히 4배 줄지만, 편향 160개는 32비트 정수로 남아 640바이트를 그대로 씁니다.',
  },
  {
    id: 'blocks', title: '블록 하나에 든 매개변수', files: ['tiny-transformer.safetensors'],
    text: '이 파일에는 똑같은 블록 네 개가 있고 그림에서는 하나로 접혀 있습니다. 블록 하나에 든 매개변수 수를 적으세요.',
    label: '매개변수 수', answer: 12352, check: (text) => whole(text) === 12352,
    hint: '그림에서 ‘0 … 3 ×4’ 묶음을 누르면 하나에 몇 개씩 있는지 나옵니다.',
    reason: '어텐션 행렬 네 개 4 × 32² = 4,096개, 피드포워드 두 개 2 × 32 × 128 = 8,192개, 정규화 배율 2 × 32 = 64개를 더해 12,352개입니다.',
  },
  {
    id: 'names', title: '이름을 바꿔도 연결은 남을까', files: ['attention-6heads.onnx'], send: true,
    text: '모델을 편집 화면으로 보낸 뒤 요소 scores의 이름을 ‘점수’로 바꾸세요. 그다음 요소 scale을 골라 연결을 보세요. 점수에서 오는 연결은 어떻게 됩니까?',
    label: '연결', options: ['새 이름으로 그대로 이어져 있다', '끊어져 누락된 요소로 나온다', 'scores라는 옛 이름으로 남는다'], answer: 0, check: (value) => Number(value) === 0,
    hint: '‘이름 적용’을 누른 뒤 요소 목록에서 scale을 고르고 ‘연결’ 아래의 왼쪽 화살표를 보세요.',
    reason: '연결은 이름이 아니라 요소의 번호를 적어 둡니다. 그래서 표시 이름을 바꿔도 같은 요소에 이어져 있고, 새 이름으로 보입니다.',
  },
];

export function mountTasks(root, { h, openExample, compareWith, find, send }) {
  let done = {};
  try { done = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { done = {}; }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(done)); } catch { /* 저장이 막힌 브라우저에서도 풀 수 있다. */ } };
  const count = h('p', { class: 'soft', role: 'status' });
  const tell = () => { const right = TASKS.filter(({ id }) => done[id]).length; count.textContent = right ? `과제 ${TASKS.length}개 가운데 ${right}개를 풀었습니다.` : '예제를 열어 직접 확인하고 답을 적으세요.'; };

  const cards = TASKS.map((task) => {
    const said = h('p', { class: 'said', 'aria-live': 'polite' });
    const mark = h('span', { class: 'mark' }, done[task.id] ? '풀었음' : '');
    const field = task.options
      ? h('select', { 'aria-label': task.label }, new Option('고르세요', ''), task.options.map((text, index) => new Option(text, index)))
      : h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', 'aria-label': task.label, placeholder: task.label });
    const start = async () => {
      if (task.files.length > 1) await compareWith(...task.files);
      else {
        await openExample(task.files[0]);
        if (task.look) find(task.look);
        if (task.send) send();
      }
    };
    const form = h('form', { onsubmit: (event) => {
      event.preventDefault();
      if (!String(field.value).trim()) { said.className = 'said'; said.textContent = task.options ? '답을 고르세요.' : '답을 적으세요.'; return; }
      const right = task.check(field.value);
      said.className = `said ${right ? 'right' : 'wrong'}`;
      said.textContent = right ? `맞습니다. ${task.reason}` : `아직 아닙니다. ${task.hint}`;
      if (right) { done[task.id] = true; mark.textContent = '풀었음'; keep(); tell(); }
    } }, h('label', {}, task.label, ' ', field), h('button', {}, '확인'));
    return h('li', { id: `net-task-${task.id}`, tabindex: '-1' }, h('h3', {}, task.title, ' ', mark), h('p', {}, task.text),
      h('button', { type: 'button', class: 'plain', onclick: start }, task.send ? '예제를 편집 화면으로 보내기' : task.files.length > 1 ? '두 예제를 열어 견주기' : '예제 열기'), form, said);
  });
  root.replaceChildren(h('h2', {}, '해 볼 과제'), count, h('ol', { class: 'tasks' }, cards));
  tell();
  return {
    go(id) {
      const index = TASKS.findIndex((task) => task.id === id);
      if (index < 0) return;
      cards[index].scrollIntoView({ block: 'center' });
      cards[index].focus({ preventScroll: true });
    },
  };
}
