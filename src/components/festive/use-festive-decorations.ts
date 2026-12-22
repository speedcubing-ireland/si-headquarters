import { useSyncExternalStore } from "react"
import { isFestiveSeason } from "@/components/festive/festive-season"

const STORAGE_KEY = "festive-decorations"
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener("storage", listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", listener)
  }
}

function isEnabled() {
  return localStorage.getItem(STORAGE_KEY) !== "off"
}

function setEnabled(enabled: boolean) {
  localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off")
  for (const listener of listeners) listener()
}

/** On by default in season; each browser remembers its own choice. */
export function useFestiveDecorations() {
  const enabled = useSyncExternalStore(subscribe, isEnabled)
  return { inSeason: isFestiveSeason(), enabled, setEnabled }
}
