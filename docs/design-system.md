# StockDeck 디자인 시스템

앱의 색상과 크기는 [디자인 토큰](../src/ui/tokens)에서 바꾸고, 화면은 [`@/ui`](../src/ui/index.ts)의 컴포넌트로 조립한다. `/design`에서 실제 차트, 표, 검색창, 대화상자에 변경이 어떻게 보이는지 확인할 수 있다.

## 미리보기 열기

Node.js 22.18 이상과 npm이 필요하다. 프로젝트 루트에서 처음 한 번 `npm ci`로 의존성을 설치한다.

```sh
npm run design
```

브라우저가 열리지 않으면 터미널에 나온 Vite 주소 뒤에 `/design`을 붙인다. `npm run dev`가 이미 실행 중이면 같은 주소에서 바로 열 수 있다. 기본 주소는 [127.0.0.1:5173/design](http://127.0.0.1:5173/design)이다.

![StockDeck 디자인 시스템에서 예시 차트와 공통 버튼을 보며 색상과 크기를 조절하는 화면](screens/design.png)

미리보기는 예시 시세로 동작한다. 별도 API 키나 데이터베이스가 필요 없고, 작업공간이나 저장된 설정을 읽거나 변경하지 않는다. [개발 전용 진입점](../design.html)은 배포 빌드에서 제외된다.

## 디자인 바꾸기

1. 상단에서 라이트·다크 테마와 화면 밀도를 선택한다. 좁은 화면에서는 슬라이더 아이콘으로 **스타일 편집**을 연다.
2. 견본을 누르거나 색상 코드를 직접 입력한다. `Enter`나 포커스 이동으로 적용하고 `Esc`로 입력을 취소한다. **전체 색상**에서 배경, 글자, 그리드, 버튼 위에 마우스를 올렸을 때의 색도 수정할 수 있다.
3. 기본 글자, 간격 배율, 아이콘 버튼 크기와 모서리를 조절한다. 밀도를 다시 선택하면 간격 배율과 버튼 크기가 해당 설정으로 돌아간다.
4. **CSS 내보내기**로 `stockdeck-tokens.css`를 받는다. 파일에는 두 테마와 현재 밀도를 기본값으로 적용한 CSS 변수가 들어 있다. `var()`로 연결된 크기 계산식도 유지된다.
5. 앱에 적용할 선언만 아래 원본 파일로 옮긴다. 개발 서버에서 원본을 바꾸면 미리보기에도 반영된다. 같은 값을 미리보기에서 편집했다면 **초기화**를 눌러 원본을 확인한다.

편집한 값은 현재 탭에만 남는다. 새로고침하면 사라지므로 필요한 값은 먼저 내보낸다. **초기화**는 두 테마의 편집 내용과 밀도를 초기화하고 현재 테마는 유지한다.

| 바꿀 항목 | 원본 | 적용 범위 |
| --- | --- | --- |
| 배경, 글자, 강조색, 상승·하락, 그림자 | [themes.css](../src/ui/tokens/themes.css) | `:root`가 기본 다크 테마다. `:root[data-theme='light']`에 같은 이름으로 라이트 값을 둔다. |
| 공통 색상, 모서리, 포커스와 팝업 효과 | [surfaces.css](../src/ui/tokens/surfaces.css) | 두 테마에 함께 반영된다. 버튼은 `--radius-md`, 입력창은 `--radius-field`를 쓴다. |
| 글꼴, 크기, 굵기, 자간 | [typography.css](../src/ui/tokens/typography.css) | `--font-md`가 기준이며 `--font-sm`, `--font-price`, 차트 축과 PNG 제목 등의 크기가 따라간다. |
| 간격, 컨트롤 높이, 화면 밀도 | [spacing.css](../src/ui/tokens/spacing.css) | `--space-1`이 간격 단위다. 기본 밀도에서 `--space-8`은 8px이다. `data-density`의 `compact`와 `comfortable`이 단위와 높이를 바꾼다. |
| 지표·비교선·도형·이벤트 | [chart.ts](../src/ui/tokens/chart.ts) | 기본 색상과 영역별 투명도를 관리한다. 사용자가 저장한 선 색상은 유지된다. |
| 보고서와 기업 지표 | [series.ts](../src/ui/tokens/series.ts) | 그래프 계열 색상과 SVG 좌표계의 글자 크기를 화면과 내보내기가 공유한다. |
| 종목 마크와 창 연결 | [marks.ts](../src/ui/tokens/marks.ts) | 종목별 표시와 기본 색상 목록을 관리한다. |

TypeScript 색상은 **색상** 아래에서 견본으로 확인하고 원본 파일에서 변경한다. CSS 내보내기에는 CSS 변수만 포함된다. [캔버스](../src/chart/canvas.ts)는 문서의 테마를 읽고 사용자가 개별 차트에 지정한 배경과 상승·하락 색상을 우선 적용한다. 화면 밀도를 바꿔도 차트 좌표나 반응형 분기점은 고정된다.

## 공통 UI 사용하기

스타일은 앱과 미리보기의 진입점에서 [base.css](../src/ui/base.css)를 한 번씩 불러온다. 화면 코드에서는 필요한 항목을 `@/ui`에서 가져온다.

```tsx
import { Button, Form, FormActions, Input } from '@/ui'

export function ListName({ save }: { save: (name: string) => void }) {
  return (
    <Form
      onSubmit={(event) => {
        event.preventDefault()
        const name = new FormData(event.currentTarget).get('name')
        if (typeof name === 'string' && name.trim()) save(name.trim())
      }}
    >
      <Input name="name" label="목록 이름" required maxLength={20} />
      <FormActions>
        <Button type="reset">초기화</Button>
        <Button type="submit" variant="primary" icon="save">저장</Button>
      </FormActions>
    </Form>
  )
}
```

| 용도 | 컴포넌트와 사용법 |
| --- | --- |
| [버튼](../src/ui/showcase/examples/Buttons.tsx) | `Button`의 기본값은 `type="button"`이다. `variant`로 `ghost`, `primary`, `secondary`, `danger`를, `size`로 `sm`, `md`, `lg`를 고른다. `IconButton`에는 동작을 설명하는 `label`을 준다. |
| [입력과 선택](../src/ui/showcase/examples/Fields.tsx) | `Input`, `Checkbox`, `Slider`, `Select`, `Textarea`에 `label` 또는 접근 가능한 이름을 준다. 작은 선택창은 `Select variant="compact"`를 쓴다. 바깥 요소에 테두리와 여백이 있는 입력창은 `variant="embedded"`를 쓴다. |
| 배치 | `Stack`은 세로 간격을, `Form`, `FormStack`, `FormActions`는 폼 배치를 공유한다. 입력창과 제출 버튼을 한 줄에 놓으려면 `Form layout="row"`를 쓴다. |
| [탭과 구간 선택](../src/ui/showcase/examples/Tabs.tsx) | 영역을 전환할 때 `Tabs`를 쓰면 방향키와 Home·End로 이동할 수 있다. 같은 영역의 옵션 선택에는 `Segmented`를 쓴다. |
| [대화상자와 메뉴](../src/ui/showcase/examples/Overlays.tsx) | `Dialog`, `Popover`, `MenuItem`, `CheckItem`, `Tooltip`으로 포커스와 닫기 동작을 공유한다. |
| [표](../src/ui/showcase/examples/Tables.tsx) | `Table`의 `variant`로 `default`, `compact`, `sticky`, `report`를 고른다. 열 이름과 셀은 표준 `thead`, `tbody`, `th`, `td`를 쓴다. |
| [종목과 시세](../src/ui/showcase/examples/Market.tsx) | `StockToolbar`에 `Timeframes`와 추가 동작을 넣는다. `StockSearch`, `Mark`, `PriceChange`, `Trend`도 따로 사용할 수 있다. |
| [아이콘](../src/ui/Icon.tsx) | **아이콘**에서 이름을 검색하고 눌러 JSX를 복사한다. 새 경로를 등록하면 이름 타입과 목록에 함께 반영된다. |

## 새 요소 추가하기

1. 여러 화면이 공유할 기본 요소는 [components](../src/ui/components)에, 종목이나 차트와 결합한 UI는 [patterns](../src/ui/patterns)에 둔다. 특정 기능에서만 필요한 배치는 해당 기능의 CSS에 둔다.
2. CSS에 토큰을 사용하고 공통 스타일 파일은 [base.css](../src/ui/base.css)에 등록한다. 컴포넌트는 [index.ts](../src/ui/index.ts)에서 내보낸다. UI 내부의 모듈끼리는 상대 경로를 사용해 순환 참조를 피한다.
3. [examples](../src/ui/showcase/examples)에 기본 내보내기(`export default`)로 동작하는 예제를 만들고 [Catalog.tsx](../src/ui/showcase/Catalog.tsx)의 `examples`에 항목을 추가한다. `id`는 고유한 링크, `file`은 확장자를 뺀 파일명이다. 예제에만 필요한 스타일은 같은 폴더에 `{id}.css`로 저장하고 예제에서 불러온다. **코드 보기**에서 TSX와 CSS 원본을 각각 복사할 수 있다.
4. 두 테마에서 키보드 조작, 비활성 상태, 긴 이름과 좁은 창을 확인하고 동작을 [브라우저 테스트](../tests/design.browser.mjs)에 추가한다.

`npm run check`는 타입, 린트, 형식과 단위 테스트를 확인한다. CSS 검사에서 미정의 변수나 직접 지정한 색상·간격이 발견되면 기존 토큰을 찾거나 용도에 맞게 새 토큰을 추가한다. `node --test tests/design.browser.mjs`는 Chrome과 임시 Vite 서버로 디자인 시스템만 검증한다. 전체 작업공간은 [검증 환경](../README.md#검증)을 준비하고 `npm run test:ui`로 확인한다.
