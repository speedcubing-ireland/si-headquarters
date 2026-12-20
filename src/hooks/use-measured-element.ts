import { useCallback, useState } from "react"

export function useMeasuredElement(defaultFont: string) {
  const [measurement, setMeasurement] = useState({
    width: 0,
    font: defaultFont,
  })
  const ref = useCallback((node: HTMLElement | null) => {
    if (!node) {
      return
    }

    let cancelled = false
    const update = () => {
      if (cancelled) {
        return
      }

      const computedStyle = getComputedStyle(node)
      const next = {
        width: node.getBoundingClientRect().width,
        font: getFont(computedStyle),
      }

      setMeasurement((current) =>
        Math.abs(current.width - next.width) < 0.5 && current.font === next.font
          ? current
          : next
      )
    }

    update()

    const resizeObserver = new ResizeObserver(update)
    resizeObserver.observe(node)
    void document.fonts.ready.then(update)

    return () => {
      cancelled = true
      resizeObserver.disconnect()
    }
  }, [])

  return [ref, measurement] as const
}

function getFont(computedStyle: CSSStyleDeclaration) {
  return (
    computedStyle.font ||
    [
      computedStyle.fontStyle,
      computedStyle.fontVariant,
      computedStyle.fontWeight,
      `${computedStyle.fontSize}/${computedStyle.lineHeight}`,
      computedStyle.fontFamily,
    ].join(" ")
  )
}
