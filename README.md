# MGUI Studio

MGUI Studio는 Minecraft 서버 GUI 제작 및 편집기입니다.

## 정식 renderer 소스
- `src/renderer/src/App.tsx`
- `src/renderer/src/App.css`
- `src/renderer/src/components/CanvasStage.tsx`
- `src/renderer/src/components/InspectorPanel.tsx`
- `src/renderer/src/types/gui.ts`
- `src/renderer/src/presets/gui-presets.ts`

저장소 최상위의 같은 이름 파일은 업로드 편의를 위한 평면 복사본입니다. 앱의 import 경로와 일치하는 정식 소스는 `src/renderer/src/`를 기준으로 관리합니다.

## 최근 변경
- v14: 슬롯 스냅 및 스마트 정렬 가이드
- v15: 버튼 외형/미리보기 상태, 독립적인 클릭 슬롯 연결 관리
- v16: DeluxeMenus YAML 미리보기 및 다운로드
- v17: 디자인 버튼별 클릭 권한 및 추가 실행 조건
- v18: 슬롯·대체 아이템·디자인 버튼의 가운데 클릭 추가 실행 조건 및 최소 통과 개수
