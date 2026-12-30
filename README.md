# Model Atlas Workbench

> **에이전트 작업 안내** · 수정 전 [AGENTS.md](./AGENTS.md)를 먼저 읽고 작업할 하위 폴더의 지침도 확인하세요. 자동으로 읽지 않는 도구에서는 첫 요청에 `저장소 루트의 AGENTS.md와 작업 경로의 하위 지침을 먼저 읽고 진행해.`를 덧붙이세요.

Umbrello의 UML 편집기와 EA 모델을 읽는 한국어 추적 도구를 함께 제공합니다. Ubuntu에서는 Python 3와 python3-tk를 설치한 뒤 저장소에서 실행하세요.

```sh
python3 workbench/desktop.py
python3 workbench/trace.py project.qea trace.html
python3 -m unittest discover -s workbench
```

모델을 선택하고 보고서를 저장하면 브라우저에서 열립니다. 다이어그램 제목을 펼치고 요소를 클릭하면 표의 해당 행으로 이동합니다. →는 출발 요소에서 도착 요소로 향하는 연결입니다. ←는 반대쪽에서 들어온 연결입니다. HTML은 단일 파일로 공유할 수 있습니다. 원본은 SQLite 읽기 전용 모드로 엽니다.

## 기능 분석과 구현 범위

| EA의 작업 | 저장소에서 대응하는 기능 | 범위 |
|---|---|---|
| 프로젝트 탐색과 시각 편집 | Umbrello의 umllistview, umlscene, umlwidgets | XMI 기반 모델 편집. QEA는 별도 읽기 경로 |
| 클래스·유스케이스·상태·시퀀스 설계 | models/diagrams 예제와 편집기 | UML 모델별 도구 제공. 전체 UML 2.5 적합성 미검증 |
| 요구사항 추적 | workbench/trace.py | 연결의 양방향 인덱스, 패키지, 연결 없는 요구사항 수, 누락 대상 표시 |
| 기존 다이어그램 탐색 | t_diagramobjects의 EA 좌표를 SVG에 투영 | 같은 뷰에 있는 요소의 모델 연결을 직선으로 표시. EA의 개별 선 배치·숨김·반복 인스턴스 표현은 생략 |
| 코드와 모델 간 변환 | umbrello/codeimport 및 codegenerators | 언어별 파서와 생성기. EA 생성 결과와의 일치 여부 미검증 |
| 모델 교환 | Umbrello XMI 읽기·쓰기, QEA 보고서 | QEA 쓰기 및 XMI 전체 버전 간 왕복 미지원 |
| 업무·시스템 시뮬레이션 | BPMN/BPSim, DMN 실행, SysML 파라메트릭, Modelica | 이번 구현 범위 밖 |
| 조직 협업 | WebEA, Pro Cloud, 권한별 모델 공유, 외부 이슈 동기화 | 이번 구현 범위 밖 |

제품 요구사항의 출처는 [SLEXN 기능 및 에디션 설명](https://www.slexn.com/product/sparx_ea/)과 [Sparx 다운로드 및 뷰어 안내](https://news.sparxsystems.com/products/ea/downloads.html)입니다. 기반 편집기의 설치는 [INSTALL](INSTALL)을 따릅니다.

## 분석 증거와 검증

Sparx 뷰어 설치 파일 요청은 HTTP 403을 반환했습니다. 바이너리 분석 대상은 Ubuntu Umbrello 23.08.5의 XMI 텍스트 추출기 xmi2pot5입니다. REA 6.8과 Ghidra 12.1.4에서 프로시저 213개를 식별했습니다. 별도 Ghidra 12.2 패스에서는 함수 211개와 QXmlStreamReader, attributes 심볼을 확인했습니다. 이 결과는 XML 속성 처리 경로에 대한 증거입니다. QEA 리더는 실제 SQLite 모델로 별도 검증했습니다. 분석 기록과 스크립트는 [evidence](workbench/evidence)에 있습니다.

실물 검사에 사용한 [공개 ClassDiagram.qea](https://github.com/KomorXD/BrainScan/blob/4c5c5b3c6367db662c61de5b7d6a6cd3b9823188/Artifacts/ClassDiagram.qea)의 SHA-256은 `8de576eedaf616d77ada9f9ccee9d0428f88db436ebecc857679a790069b6ef7`입니다. 모델 요소 40개, 연결 24개, 다이어그램 1개, 배치 레코드 22개를 확인했습니다. 별도 회귀 검사로 방향, HTML 이스케이프, 연결 없는 요구사항, 원본 보존을 검사했습니다. 한국어 창은 Xvfb에서 표시를 확인했습니다. 호스트의 ECM 개발 패키지가 없어 상속한 C++ 편집기 빌드는 검증하지 못했습니다.

## 웹에서 모델 열기

[33modeling 모델 아틀라스](https://33modeling.pages.dev/model-atlas-workbench/)에서 QEA를 선택합니다. 검색하거나 연결 대상을 눌러 이동하고 이름을 수정한 뒤 사본을 다운로드합니다. SQLite 엔진 sql.js 1.17.0은 브라우저 안에서 동작합니다. 예제는 관계 탐색용 최소 SQLite 스키마입니다. EA에서 다시 사용할 모델은 실제 QEA를 열어 시작하세요.

## 신경망 모델 열기

같은 화면의 ‘신경망 모델’에서 ONNX, safetensors, GGUF, TFLite, PyTorch, Keras 파일을 엽니다. 파일은 브라우저 안에서만 읽고 밖으로 보내지 않습니다. PyTorch 파일에 든 프로그램은 실행하지 않습니다.

- 매개변수 수, 자료형별 용량, 가장 큰 층 열 개를 셉니다.
- 층과 연결을 그림으로 보고, 층을 누르면 드나드는 값의 모양, 설정, 가중치 값의 분포와 표가 나옵니다. 연결이 적혀 있지 않은 파일은 이름으로 묶습니다.
- 연 모델끼리 층 수, 매개변수 수, 가중치 모양을 견줍니다. 요약은 이 브라우저에만 남습니다.
- ‘편집 화면으로 보내기’를 누르면 층은 요소로, 층 사이의 연결은 연결로 옮겨 ‘EA 모델’ 화면에서 엽니다.
- 구조 그림은 PNG와 SVG로, 층 목록은 CSV로, 가중치는 NumPy의 NPY로 저장합니다.

파일을 읽는 코드는 [Netron](https://github.com/lutzroeder/netron) 9.4.2(MIT)에서 필요한 형식만 묶었습니다. 라이선스 전문은 [web/network/LICENSE.txt](web/network/LICENSE.txt)에 있습니다.
