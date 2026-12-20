import { measureNaturalWidth, prepareWithSegments } from "@chenglou/pretext"

const MIN_TRUNCATED_GRAPHEMES = 4
const ELLIPSIS = "..."
const TEXT_WIDTH_BUFFER_PX = 2
const CHEVRON_WIDTH_PX = 16
const PATH_GAP_WIDTH_PX = 4
const PROGRESS_TO_LABEL_GAP_PX = 8
const LABEL_BADGE_CHROME_WIDTH_PX = 18
const PROGRESS_BADGE_CHROME_WIDTH_PX = 28
const BLOCK_BADGE_CHROME_WIDTH_PX = 24

export const DEFAULT_TASK_PATH_FONT =
  '400 14px "Noto Sans Variable", sans-serif'

const BADGE_FONT = '500 12px "Noto Sans Variable", sans-serif'

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })

interface TaskPath {
  taskText: string
  subtaskText: string
  pathWidth: number
}

export interface TaskPathLayoutInput {
  taskTitle: string
  subtaskTitle: string
  subtaskIndicator: string | null
  hasBlockIndicator: boolean
  labels: TaskPathLabelInput
  textFont: string
}

interface TaskPathLabelInput {
  count: number
  primaryName?: string
}

export function resolveTaskPathLayout(
  input: TaskPathLayoutInput,
  availableWidth: number
) {
  return selectTaskPathLayout(
    buildTaskPathCandidates(input),
    getLabelCandidateTexts(input.labels),
    availableWidth
  )
}

export function selectTaskPathLayout(
  paths: Iterable<TaskPath>,
  labels: string[],
  availableWidth: number
) {
  const options = labels.map((text) => ({
    text,
    width: measureLabelSlotWidth(text),
  }))
  const compact = options.at(-1) ?? { text: "", width: 0 }
  let fallback: TaskPath = { taskText: "", subtaskText: "", pathWidth: 0 }
  for (const path of paths) {
    fallback = path
    if (availableWidth <= 0) break
    const space = availableWidth - path.pathWidth
    if (space < 0) continue
    const label = options.find(({ width }) => width <= space)
    if (label) return attachLabel(path, label)
  }
  return attachLabel(fallback, compact)
}

function attachLabel(path: TaskPath, label: { text: string; width: number }) {
  return {
    ...path,
    labelText: label.text,
    totalWidth: path.pathWidth + label.width,
  }
}

export function* buildTaskPathCandidates({
  taskTitle,
  subtaskTitle,
  subtaskIndicator,
  hasBlockIndicator,
  textFont,
}: TaskPathLayoutInput): Generator<TaskPath> {
  const indicators = measureIndicatorsWidth(subtaskIndicator, hasBlockIndicator)
  const width = (text: string) => measureTextForDom(text, textFont)
  const path = (taskText: string, subtaskText: string): TaskPath => ({
    taskText,
    subtaskText,
    pathWidth: pathWidth(width(taskText), width(subtaskText), indicators),
  })
  yield path(taskTitle, subtaskTitle)

  const task = splitGraphemes(taskTitle)
  if (!subtaskTitle) {
    for (let n = task.length - 1; n >= MIN_TRUNCATED_GRAPHEMES; n--) {
      yield path(getTextVariant(task, n), "")
    }
  } else {
    const parent = splitGraphemes(subtaskTitle)
    const fullWidth = width(taskTitle)
    let cap = parent.length
    while (cap > 0 && width(getTextVariant(parent, cap)) > fullWidth) cap--
    if (cap === 0) {
      yield path(taskTitle, "")
    } else {
      for (let n = parent.length - 1; n >= cap; n--) {
        yield path(taskTitle, getTextVariant(parent, n))
      }
      const minimum = Math.min(cap, MIN_TRUNCATED_GRAPHEMES)
      for (let n = task.length - 1; n >= MIN_TRUNCATED_GRAPHEMES; n--) {
        const title = getTextVariant(task, n)
        const limit = (width(title) * 2) / 3
        while (cap > minimum && width(getTextVariant(parent, cap)) > limit)
          cap--
        yield path(title, getTextVariant(parent, cap))
      }
    }
    yield path(getTextVariant(task, MIN_TRUNCATED_GRAPHEMES), "")
  }
  yield path("", "")
}

function pathWidth(
  taskWidth: number,
  subtaskWidth: number,
  indicatorsWidth: number
) {
  const showsChevron = taskWidth > 0 && subtaskWidth > 0
  const segmentCount =
    (taskWidth > 0 ? 1 : 0) +
    (showsChevron ? 1 : 0) +
    (subtaskWidth > 0 ? 1 : 0) +
    (indicatorsWidth > 0 ? 1 : 0)
  const pathGapCount = Math.max(0, segmentCount - 1)

  return (
    taskWidth +
    (showsChevron ? CHEVRON_WIDTH_PX : 0) +
    subtaskWidth +
    indicatorsWidth +
    PATH_GAP_WIDTH_PX * pathGapCount
  )
}

export function measureIndicatorsWidth(
  subtaskIndicator: string | null,
  hasBlockIndicator: boolean
) {
  const progressWidth =
    subtaskIndicator === null
      ? 0
      : measureBadgeWidth(subtaskIndicator, PROGRESS_BADGE_CHROME_WIDTH_PX)
  const blockWidth = hasBlockIndicator
    ? measureBadgeWidth("", BLOCK_BADGE_CHROME_WIDTH_PX)
    : 0

  if (progressWidth === 0) {
    return blockWidth
  }

  if (blockWidth === 0) {
    return progressWidth
  }

  return progressWidth + blockWidth + PATH_GAP_WIDTH_PX
}

function measureLabelSlotWidth(label: string) {
  if (label.length === 0) {
    return 0
  }

  return (
    PROGRESS_TO_LABEL_GAP_PX +
    measureBadgeWidth(label, LABEL_BADGE_CHROME_WIDTH_PX)
  )
}

export function getLabelCandidateTexts({
  count,
  primaryName,
}: TaskPathLabelInput) {
  if (count <= 0) return [""]
  if (count === 1) {
    return getSingleLabelCandidateTexts(primaryName ?? "")
  }

  return getCountLabelCandidateTexts(count)
}

function getSingleLabelCandidateTexts(label: string) {
  const fallback = "+1"
  if (label.length === 0) return [fallback]

  const graphemes = splitGraphemes(label)
  const candidates = [label]

  for (
    let count = graphemes.length - 1;
    count >= MIN_TRUNCATED_GRAPHEMES;
    count -= 1
  ) {
    candidates.push(getTextVariant(graphemes, count))
  }

  candidates.push(fallback)
  return [...new Set(candidates)]
}

function getCountLabelCandidateTexts(count: number) {
  const prefix = `+${String(count)}`
  const suffix = "Labels"
  const candidates = [`${prefix} ${suffix}`]

  for (
    let suffixLength = suffix.length - 1;
    suffixLength >= 1;
    suffixLength -= 1
  ) {
    candidates.push(`${prefix} ${suffix.slice(0, suffixLength)}`)
  }

  candidates.push(prefix)
  return candidates
}

function getTextVariant(graphemes: string[], graphemeCount: number) {
  if (graphemeCount <= 0) {
    return ""
  }

  if (graphemeCount >= graphemes.length) {
    return graphemes.join("")
  }

  return `${graphemes.slice(0, graphemeCount).join("")}${ELLIPSIS}`
}

function splitGraphemes(value: string) {
  return Array.from(segmenter.segment(value), ({ segment }) => segment)
}

function measureTextForDom(text: string, font: string) {
  if (text.length === 0) {
    return 0
  }

  return Math.ceil(measureText(text, font) + TEXT_WIDTH_BUFFER_PX)
}

function measureBadgeWidth(text: string, chromeWidth: number) {
  return Math.ceil(measureText(text, BADGE_FONT) + chromeWidth)
}

function measureText(text: string, font: string) {
  if (text.length === 0) {
    return 0
  }

  return measureNaturalWidth(prepareWithSegments(text, font))
}
