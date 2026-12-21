import { useId, useState, type ReactNode } from "react"
import { format, parseISO } from "date-fns"
import { CalendarIcon } from "lucide-react"
import { SelectorButton } from "@/components/data-selectors/selector-face"
import { Calendar } from "@/components/ui/calendar"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

export function AuctionDateTimeField({
  label,
  value,
  onChange,
  children,
  invalid,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
  invalid?: boolean
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const [date, time] = value.split("T")
  const day = parseISO(date)
  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex flex-wrap gap-2">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <SelectorButton
              id={id}
              type="button"
              className="flex-1"
              aria-label={`${label} on ${format(day, "d MMM yyyy")}`}
            >
              <CalendarIcon />
              {format(day, "d MMM yyyy")}
            </SelectorButton>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="single"
              required
              defaultMonth={day}
              selected={day}
              onSelect={(next) => {
                onChange(`${format(next, "yyyy-MM-dd")}T${time}`)
                setOpen(false)
              }}
            />
          </PopoverContent>
        </Popover>
        <Input
          aria-label={label + " at"}
          type="time"
          value={time}
          aria-invalid={invalid}
          required
          className="w-auto"
          onChange={(event) => {
            onChange(date + "T" + event.target.value)
          }}
        />
      </div>
      {children}
    </Field>
  )
}
