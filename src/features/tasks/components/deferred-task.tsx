import { useState, type ReactNode } from "react"
import type { TaskInlineRow } from "@/convex/tasks/inlineRow"

const observers = new WeakMap<Element, IntersectionObserver>()
const activate = new WeakMap<Element, () => void>()

function observeTask(node: HTMLElement, onVisible: () => void) {
  const root = node.closest("[data-page-content]")
  if (!root || typeof IntersectionObserver === "undefined") {
    onVisible()
    return
  }
  let observer = observers.get(root)
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) activate.get(entry.target)?.()
        }
      },
      { root, rootMargin: "480px 0px" }
    )
    observers.set(root, observer)
  }
  activate.set(node, onVisible)
  observer.observe(node)
  return () => {
    observer.unobserve(node)
    activate.delete(node)
  }
}

export function DeferredTask({
  defer,
  row,
  children,
  className,
}: {
  defer: boolean
  row: TaskInlineRow
  children: ReactNode
  className: string
}) {
  const [ready, setReady] = useState(!defer)
  const [focused, setFocused] = useState(false)
  if ((!defer || ready) && !focused) return children
  return (
    <a
      ref={(node) => {
        if (node && defer && !ready)
          return observeTask(node, () => {
            setReady(true)
          })
      }}
      className={className}
      href={`/tasks/${row.task._id}`}
      onFocus={() => {
        setFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
      }}
    >
      {row.task.name}
    </a>
  )
}
