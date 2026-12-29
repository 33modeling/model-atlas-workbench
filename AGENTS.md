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
