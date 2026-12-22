// 저장용 캔버스의 실제 문자열을 모아, 폰트나 픽셀 비율에 의존하지 않고 범례와 대조한다.
export async function chartPng(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  await button('차트 메뉴').click()
  const capture = await page.evaluateHandle(() => {
    const labels = []
    const proto = CanvasRenderingContext2D.prototype
    const draw = proto.fillText
    proto.fillText = function (...args) {
      if (!this.canvas.isConnected) labels.push(args[0])
      return draw.apply(this, args)
    }
    return {
      labels,
      restore() {
        proto.fillText = draw
      },
    }
  })
  try {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      button('PNG로 저장').click(),
    ])
    await file.path()
    return { name: file.suggestedFilename(), labels: await capture.evaluate((c) => c.labels) }
  } finally {
    await capture.evaluate((c) => c.restore())
    await capture.dispose()
  }
}
