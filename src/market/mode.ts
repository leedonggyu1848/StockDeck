// 데모는 명시적으로 선택한다. 연결 오류가 발생해도 실제 계열에 예시 값을 섞지 않는다.
export const live =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') !== '1'

export const localKey = (name: string) => (live ? 'stockdeck.krx.' + name : 'orbit.' + name)
