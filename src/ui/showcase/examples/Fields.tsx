import { useState } from 'react'
import { Checkbox, Input, Select, Slider, Stack, Textarea } from '@/ui'
import '@/ui/showcase/examples/fields.css'

export default function Fields() {
  const [enabled, setEnabled] = useState(true)
  const [opacity, setOpacity] = useState(80)
  return (
    <div className="ds-fields">
      <Stack>
        <Input label="지표 이름" defaultValue="이동평균선" maxLength={30} />
        <Select label="가격 기준" defaultValue="종가">
          <option>시가</option>
          <option>종가</option>
          <option>고가</option>
          <option>저가</option>
        </Select>
        <Input label="기간" type="number" min={1} max={240} defaultValue={20} />
        <Checkbox
          label="메모 사용"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <Textarea aria-label="지표 메모" placeholder="메모를 입력하세요" disabled={!enabled} />
        <Select label="선 모양" variant="compact" defaultValue="실선">
          <option>실선</option>
          <option>파선</option>
          <option>점선</option>
        </Select>
        <Slider
          label={'불투명도 ' + opacity + '%'}
          aria-label="불투명도"
          aria-valuetext={opacity + '%'}
          min={0}
          max={100}
          value={opacity}
          onChange={(e) => setOpacity(e.target.valueAsNumber)}
        />
      </Stack>
    </div>
  )
}
