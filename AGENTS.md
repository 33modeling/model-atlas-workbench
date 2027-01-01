> **작업 순서** · 이 문서와 [프로젝트 안내](./README.md)를 먼저 읽는다. 수정할 파일까지 경로를 따라 하위 지침을 확인하고, 기존 변경 사항과 이번 작업의 검증 범위를 구분한다.

<!-- repo-navigation:begin -->
# 에이전트 작업 가이드 · model-atlas-workbench

Model Atlas Workbench — Umbrello의 UML 편집기와 EA 모델을 읽는 한국어 추적 도구를 함께 제공합니다. Ubuntu에서는 Python 3와 python3-tk를 설치한 뒤 저장소에서 실행하세요.

- EA 모델의 패키지·요소 ID가 추적 화면의 링크와 일치하는지 작은 예제로 대조한다. 같은 표시 이름을 가진 요소, 순환 관계, 대상이 없는 링크를 분리한다. 웹 추적 도구 변경과 Umbrello 자체의 편집기 빌드를 구분한다.
- 작업 전 읽을 문서 · `README.md`.

## 변경 지점 찾기

- 환경·빌드 설정 · `CMakeLists.txt`, `doc/CMakeLists.txt`, `tools/CMakeLists.txt`, `umbrello/CMakeLists.txt`, `unittests/CMakeLists.txt`. 버전과 작업 디렉터리를 확인하고 기존 잠금 파일을 유지한다.
- 진입 후보 — `web/app.js` · `query`, `list`, `openModel`, `details` · `URL.createObjectURL`
- 화면 구성 — `web/index.html` · `save`, `file`, `sample`, `status`
- 진입 후보 — `umbrello/main.cpp` · `initDocument`, `exportAllViews`, `getFiles`, `showGUI`
- 진입 후보 — `umbrello/docgenerators/main.cpp` · `nbparams`
- 진입 후보 — `lib/kdev5-php/parser/main.cpp`
- `umbrello/umlapp.cpp` · `want_save`, `saveState`, `count`, `UMLApp`
- `umbrello/model_utils.cpp` · `typeIsFolder`, `typeIsRootView`, `typeIsContainer`, `typeIsAllowedInDiagram`
- 상태·저장 — `umbrello/optionstate.cpp` · `setOptionState`, `OptionState`, `GeneralState`, `ClassState`

## 신경망 모델 화면과 함께 묶은 오픈 소스

`web/index.html`의 `#network` 화면이다. `web/network/entry.js`가 화면을 바꾸고, 처음 열 때 `network.js`를 받는다. 형식마다 필요한 코드(`web/network/netron/`)는 그 형식의 파일을 열 때만 받는다.

| 쓴 것 | 원본 | 라이선스 |
|---|---|---|
| `web/network/netron/` | [Netron](https://github.com/lutzroeder/netron) 9.4.2 `a85e6a03a1746494e54e898c96bd6aa1ffae7ced`의 형식 여섯 가지 | MIT |
| `web/network/netron/dagre.js` | Netron이 고쳐 쓴 [dagre](https://github.com/dagrejs/dagre), [graphlib](https://github.com/dagrejs/graphlib) | MIT |
| `web/network/examples/` | `workbench/netron/make_examples.py`가 난수로 만든 모델 | 이 저장소 |

- 고칠 곳: 파일 읽기와 값 셈 `reader.js`, 워커 `worker.js`, 화면 `network.js`, 그림 `graph.js`, 우리말 이름 `words.js`, 견주기 `compare.js`, 과제 `tasks.js`, 모양 `network.css`.
- `web/network/netron/`은 만들어진 파일이다. 고칠 때는 `workbench/netron/build.mjs`의 `patches`를 고치고 다시 묶는다.
  ```sh
  git clone https://github.com/lutzroeder/netron <폴더>
  cd workbench/netron && npm ci --ignore-scripts && node build.mjs <폴더>
  ```
  원본의 화면, 사용 통계(`base.Telemetry`), 새 판 확인, 쿠키 동의, `mlir-metadata.json`처럼 여기서 쓰지 않는 자료는 넣지 않는다.
- 검사: `cd workbench/netron && npm test`. 예제의 층 수, 매개변수 수, 용량, 값 통계를 파이썬으로 센 `test/expected.json`과 견주고, 깨진 파일, 나뉜 파일, 2GB가 넘는 파일을 열어 본다. `npm run test:page`는 웹 서버 없이 `web/`을 크롬으로 열어 폭 390과 1280에서 끝까지 눌러 본다(`CHROME_PATH`, 다른 폴더를 볼 때는 `SITE`).
- 예제를 바꾸면 `make_examples.py`를 두 번(두 번째는 `torch`) 돌리고 `expected.json`과 `tasks.js`의 답을 함께 고친다. `test/tasks.test.mjs`가 답을 다시 센다.
- 틀리기 쉬운 곳
  - 선은 netron의 `Value.name`이 같은 것끼리 잇는다. TFLite의 이름 뒤에는 줄바꿈과 번호가 붙으므로 잇기 전에 다듬으면 선이 끊어진다.
  - GGUF에는 연결이 없다. netron이 구조 이름에 맞춰 이은 순서이므로 화면에서도 그렇게 밝힌다.
  - 계산 그림에 하나만 적힌 실수, 모양과 자리 번호는 매개변수로 세지 않는다. 함께 쓰는 가중치는 한 번만 센다(`reader.js`의 `learned`, `addTensor`).
  - PyTorch 파일은 netron의 파이썬 흉내(`python.js`)로 값만 읽는다. 파일 속 프로그램을 실행하는 길을 만들지 않는다.
  - ‘편집 화면으로 보내기’는 `web/app.js`의 `openModel`과 `vendor/sql-asm.js`의 `initSqlJs`를 부른다. 두 이름을 바꾸면 `network.js`의 `qea`, `send`도 고친다.
  - 허브는 `web/index.html`에 학습 단원을 덧붙인다. `entry.js`는 단원 `course-extension-unit`, `course-extension-unit-2`, `core-practice-unit`이 있을 때만 예제로 가는 길을 붙인다.

## 함께 추적할 참조

- `web/index.html`에서 참조하는 경로 · `web/style.css`, `web/app.js`.
- `workbench/test_trace.py`에서 참조하는 경로 · `workbench/trace.py`.
- 이름이나 형식을 바꾸기 전에 참조 측의 기본값과 경로 해석을 확인한다. 직접 적힌 참조만으로 동적 로딩이나 모든 호출 관계가 드러나지는 않는다.
- 작성 당시 변경 이력에서 함께 살펴볼 파일 · `workbench/evidence/REPORT.ko.md`, `web/app.js`, `web/index.html`. 작업 시점에는 `git log -5 --oneline -- .`에서 범위를 다시 확인한다.

## 작업 순서와 회귀 기준

- `web/app.js` · `list` 정의 부근의 `query`, `details` 호출을 대조한다. 입력 가공과 결과 반영 중 어느 단계에서 값이 달라지는지 나눠 본다.
- `workbench/trace.py`의 `report` 본문에서 `diagram_views` 호출을 확인한다. 반환 형식이나 예외 처리를 바꾸면 이 호출부의 분기도 검토한다.
- 대표 입력 한 건으로 변경 전 결과를 남긴다. 정상 입력과 빈 값, 경계값을 비교한다. 성공 후 같은 동작을 다시 수행했을 때 이전 결과와 상태가 섞이지 않는지 확인한다.
- 모바일 세로 화면과 넓은 화면에서 긴 제목, 키보드 포커스, 뒤로 이동과 다시 열기를 확인한다. 표시만 바꾼 경우 저장 형식과 원본 값이 유지되는지 대조한다.

## 검증과 인계

- `workbench/test_trace.py`에서 `workbench/trace.py` 참조를 확인한다. 검토할 사례 · `test_direction_and_orphan`.
- 검사 후보 · `workbench/test_trace.py` — `test_direction_and_orphan`, `TraceTest`.
- 검사 후보 · `lib/kdev5-php/duchain/tests/expressionparser.cpp` — `TestExpressionParser`.
- 검사 후보 · `lib/kdevplatform/tests/testcore.cpp` — `qWait`, `TestCore`.
- 검사 후보 · `lib/kdevplatform/tests/autotestshell.cpp` — `KDevelop`.
- 작업 전후 `git status --short`로 기존 변경을 구분한다. `git diff --cached --check`와 `git diff --cached --stat`으로 커밋 범위를 확인한다. 실행한 검사와 미실행 사유를 구분하고 인증값과 개인 자료는 제외한다.
<!-- repo-navigation:end -->

<!-- guide-maintenance:begin -->
## 작업 지침을 갱신할 때

- 구성 파일이 선택하는 모듈을 확인한다. 변경 전후 같은 입력을 열어 표시되는 구조와 연결 관계를 대조한다. (`CMakeLists.txt`, `CODING-STYLE`)
- 원본이나 생성 경로가 바뀌면 이 문서의 해당 경로와 검증 방법을 갱신한다. 실행 명령은 작업 위치와 통과 기준을 함께 적고 배포 단계가 있으면 반영 대상까지 확인한다.
- 새 저장소를 만들면 그 코드와 설정을 조사해 첫 커밋에 루트 `AGENTS.md`를 포함한다. 목적, 편집 원본과 생성물, 검증한 명령과 통과 기준, 해당하는 배포 절차를 적고 첫 푸시 후 원격 파일을 확인한다.
<!-- guide-maintenance:end -->

## 함께 묶은 오픈 소스

[3D Force Graph 1.82.0](https://github.com/vasturiano/3d-force-graph) · MIT. EA의 ‘입체 연결 보기’는 `web/app.js`와 `web/style.css`를 고친다. `t_connector.Direction`이 있으면 명시한 단방향만 쓰고, 열이 없는 예제와 신경망 변환본은 시작 요소에서 끝 요소로 읽는다. 같은 이름, 순환, 누락된 대상은 요소 번호로 구별한다.

- 저장소 루트에서 빈 임시 폴더에 `npm pack --ignore-scripts 3d-force-graph@1.82.0`을 받아 풀고 `bash workbench/pack-graph.sh <임시폴더>/package`로 다시 묶는다. 배포 파일 수를 유지하기 위해 `web/vendor/sql-asm.js` 뒤에 붙인다. 버전을 바꾸면 스크립트의 버전과 `web/vendor/LICENSE`의 내장 라이브러리 고지도 대조한다.
- 루트에서 `python3 -B -m unittest discover -s workbench`, `workbench/netron`에서 `npm test`와 `/home/kms/dev/oss-links/tools/slot.sh npm run test:page`를 실행한다. 같은 폴더에서 `WIDTH=390 /home/kms/dev/oss-links/tools/slot.sh node test/trace.mjs`를 폭 820과 1280에서도 실행한다. 회전, 선택, 분기, 이름 변경, 신경망 전송이 모두 통과하면 `web/`이 배포본이다.
