import { TreePineIcon } from "lucide-react"
import { useFestiveDecorations } from "@/components/festive/use-festive-decorations"
import {
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"

export function FestiveMenuItem() {
  const { inSeason, enabled, setEnabled } = useFestiveDecorations()
  if (!inSeason) return null

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem checked={enabled} onCheckedChange={setEnabled}>
        <TreePineIcon />
        Festive decorations
      </DropdownMenuCheckboxItem>
    </>
  )
}
