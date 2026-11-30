# 모델 아틀라스 분석 보고서

Ghidra · 네이티브로 조사한 대상은 xmi2pot5입니다.

## 분석 결과

- elf · x86_64 · SHA-256 abd5c51182c8d0b311c97d26a5222e0d22c48029df2c85ec5de5931021882578
- REA 6.8.0 / Ghidra 12.1.4 · 프로시저 213개, 문자열 143개, 세그먼트 33개. 증거 ID ev_02bf2f5dad02b0206c9373762a3672d23c9a33eeeee53de499477afad2720f57
- 독립 headless 패스의 함수 211개. QXmlStreamReader, attributes, atEnd 심볼로 XML 스트림과 속성을 읽는 인터페이스를 확인했다.

## 구현 기능

- QEA 읽기
- 요소·패키지·연결 탐색
- 좌표 기반 다이어그램
- 이름 변경과 사본 저장

## 검증 범위

Sparx EA 본체 분석 기록은 없다. QEA 동작은 별도 실물 검사에서 요소 40개·연결 24개로 검증했다.

[전체 보고서](https://33modeling.pages.dev/rea-board/reports.html#model-atlas-workbench)
