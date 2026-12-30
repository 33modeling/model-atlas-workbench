// 모델 아틀라스의 두 화면(EA 모델, 신경망 모델)을 주소의 #으로 바꾼다. 신경망 화면의 코드는 처음 열 때 받는다.
const panel = document.getElementById('network');
const views = document.getElementById('views');
const others = [...panel.parentElement.children].filter((part) => part !== panel && (part.tagName === 'P' || part.tagName === 'SECTION'));
let screen = null;

function show() {
  const open = location.hash.startsWith('#network');
  panel.hidden = !open;
  for (const part of others) part.toggleAttribute('data-away', open);
  for (const link of views.querySelectorAll('a')) {
    if ((link.getAttribute('href') === '#network') === open) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (!open) return;
  screen ??= import('./network.js').then((code) => code.build(panel)).catch(() => {
    screen = null;
    panel.textContent = '화면을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로 고쳐 주세요.';
    return null;
  });
  screen.then((ready) => ready?.go(decodeURIComponent(location.hash.slice('#network'.length).replace(/^\//, ''))));
}

// 허브가 붙인 학습 단원에서 같은 내용을 다룬 예제로 바로 간다. 단원이 없으면 아무것도 하지 않는다.
const UNITS = { 'course-extension-unit': ['names', '신경망 예제로 이름과 연결 확인하기'], 'course-extension-unit-2': ['heads', '헤드 6개와 8개인 예제 모델로 확인하기'], 'core-practice-unit': ['residual', '피드포워드 예제 모델로 확인하기'] };
for (const [id, [task, text]] of Object.entries(UNITS)) {
  const unit = document.getElementById(id);
  const answer = unit?.querySelector('article > details, :scope > details');
  if (!answer) continue;
  const link = document.createElement('a');
  link.href = `#network/task/${task}`;
  link.textContent = text;
  link.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;color:#145956;font-weight:600';
  link.addEventListener('click', () => {
    link.closest('dialog')?.close();
    if (unit.tagName === 'DETAILS' && !link.closest('dialog')) unit.open = false;
    // 같은 과제를 다시 눌러도 그 자리로 간다.
    if (location.hash === link.hash) show();
  });
  answer.after(link);
}

addEventListener('hashchange', show);
show();
