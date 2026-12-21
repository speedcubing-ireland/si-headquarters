import { useId } from "react"
import { useFestiveDecorations } from "@/components/festive/use-festive-decorations"
import "./festive-overlay.css"

const BULBS = [
  { color: "#ef4444", x: 15, y: 7 },
  { color: "#facc15", x: 45, y: 11 },
  { color: "#22c55e", x: 75, y: 11 },
  { color: "#3b82f6", x: 105, y: 7 },
]

/** A string of lights that repeats every 120px along the top of the screen. */
function Lights() {
  const id = useId()
  return (
    <svg className="festive-lights">
      <defs>
        <pattern
          id={`${id}wire`}
          width="120"
          height="24"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 0 Q60 18 120 0"
            fill="none"
            stroke="#166534"
            strokeWidth="1.5"
          />
        </pattern>
        {BULBS.map(({ color, x, y }) => (
          <pattern
            key={color}
            id={`${id}${color.slice(1)}`}
            width="120"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <ellipse
              cx={x}
              cy={y + 3}
              rx="6"
              ry="7.5"
              fill={color}
              opacity="0.25"
            />
            <rect x={x - 1.5} y={y - 4} width="3" height="3" fill="#166534" />
            <ellipse cx={x} cy={y + 3} rx="3" ry="4.5" fill={color} />
          </pattern>
        ))}
      </defs>
      <rect width="100%" height="24" fill={`url(#${id}wire)`} />
      {BULBS.map(({ color }, index) => (
        <rect
          key={color}
          className="festive-bulbs"
          style={{ animationDelay: `${String(index * -1.6)}s` }}
          width="100%"
          height="24"
          fill={`url(#${id}${color.slice(1)})`}
        />
      ))}
    </svg>
  )
}

function Reindeer({ x, redNose = false }: { x: number; redNose?: boolean }) {
  return (
    <g transform={`translate(${String(x)} 0)`}>
      <g
        fill="none"
        stroke="#8b5a2b"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 47 L4 57 L-3 61" />
        <path d="M15 48 L11 60 L4 66" />
        <path d="M37 47 L47 54 L45 63" />
        <path d="M34 48 L41 59 L37 67" />
      </g>
      <path d="M8 38 Q3 34 4 30 Q10 32 12 37 Z" fill="#f5efe6" />
      <ellipse cx="25" cy="42" rx="17" ry="8.5" fill="#a16b3a" />
      <path d="M33 40 L41 21 L50 26 L42 45 Z" fill="#a16b3a" />
      <path
        d="M41 19 Q46 13 53 18 L62 24 Q63 29 57 29 L46 28 Z"
        fill="#a16b3a"
      />
      <path d="M42 19 L35 16 L40 23 Z" fill="#8b5a2b" />
      <g fill="none" stroke="#d6b98c" strokeWidth="2.2" strokeLinecap="round">
        <path d="M46 16 Q42 8 45 1 M44 9 L38 5" />
        <path d="M49 16 Q50 8 56 3 M51 9 L48 4" />
      </g>
      <circle cx="51" cy="21" r="1.4" fill="#1c1917" />
      <circle
        cx="62"
        cy="25"
        r={redNose ? 3.4 : 2}
        fill={redNose ? "#ef4444" : "#1c1917"}
      />
      <path
        d="M31 34 Q36 42 34 50"
        fill="none"
        stroke="#dc2626"
        strokeWidth="2.5"
      />
    </g>
  )
}

function Sleigh() {
  return (
    <div className="festive-sleigh">
      <svg viewBox="0 0 330 100">
        <path
          d="M78 44 Q130 58 162 42 T234 42 T306 42"
          fill="none"
          stroke="#b45309"
          strokeWidth="1.5"
        />
        <Reindeer x={118} />
        <Reindeer x={190} />
        <Reindeer x={262} redNose />

        <path
          d="M6 30 Q-2 12 16 10 Q32 10 30 34 Z"
          fill="#7c4a1e"
          stroke="#5b3413"
        />
        <path d="M12 12 Q16 4 22 11" fill="none" stroke="#facc15" />

        <path d="M38 58 Q36 30 52 28 Q70 28 70 58 Z" fill="#dc2626" />
        <path d="M58 36 Q72 38 80 44 L78 49 Q66 46 56 44 Z" fill="#dc2626" />
        <circle cx="81" cy="46" r="3.5" fill="#f8fafc" />
        <circle cx="55" cy="20" r="9" fill="#f6c9a8" />
        <path d="M48 22 Q50 36 60 35 Q67 30 64 21 Q56 27 48 22 Z" fill="#fff" />
        <path d="M45 14 Q48 0 62 6 Q66 10 65 14 Z" fill="#dc2626" />
        <path
          d="M49 6 Q38 4 35 13"
          stroke="#dc2626"
          strokeWidth="5"
          fill="none"
        />
        <circle cx="35" cy="14" r="3.5" fill="#fff" />
        <rect x="43" y="12" width="24" height="5" rx="2.5" fill="#fff" />
        <circle cx="59" cy="20" r="1.2" fill="#1c1917" />

        <path
          d="M2 30 Q4 66 24 68 L82 68 Q98 66 96 46 Q88 54 74 50 Q40 48 30 36 Q18 22 2 30 Z"
          fill="#b91c1c"
          stroke="#facc15"
          strokeWidth="2"
        />
        <path
          d="M26 68 L24 80 M72 68 L74 80 M6 80 L92 80 Q106 80 104 68"
          fill="none"
          stroke="#facc15"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    </div>
  )
}

/** Seasonal decoration only: it never takes clicks or focus. */
export function FestiveOverlay() {
  const { inSeason, enabled } = useFestiveDecorations()
  if (!inSeason || !enabled) return null

  return (
    <div className="festive-overlay" aria-hidden="true">
      <Lights />
      <Sleigh />
    </div>
  )
}
