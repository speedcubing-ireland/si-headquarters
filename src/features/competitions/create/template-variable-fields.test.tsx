import { expect, test, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { TemplateVariableFields } from "./template-variable-fields"

const state = vi.hoisted(() => ({
  multipleValue: [] as string[],
  singleValue: null as string | null,
  change: undefined as ((ids: string[]) => void) | undefined,
  onChange: vi.fn(),
}))

vi.mock("convex/react", () => ({ useQuery: () => undefined }))

vi.mock("@/components/data-selectors/user-selector", () => ({
  MultiPropertyButton: ({
    value,
    onChange,
  }: {
    value: string[]
    onChange: (ids: string[]) => void
  }) => {
    state.multipleValue = value
    state.change = onChange
    return null
  },
  SinglePropertyButton: ({ value }: { value: string | null }) => {
    state.singleValue = value
    return null
  },
}))

function renderField(people: string | string[]) {
  renderToStaticMarkup(
    createElement(TemplateVariableFields, {
      values: { people },
      variables: [
        {
          key: "people",
          label: "People",
          type: Array.isArray(people) ? "users" : "user",
          required: false,
          defaultValue: null,
          description: null,
          teamName: null,
        },
      ],
      onChange: state.onChange,
    })
  )
}

test("adding a second user preserves the first before labels have loaded", () => {
  renderField(["alice"])
  expect(state.multipleValue).toEqual(["alice"])
  state.change?.([...state.multipleValue, "ben"])
  expect(state.onChange).toHaveBeenCalledWith("people", ["alice", "ben"])
})

test("a single user value does not become empty while its label loads", () => {
  renderField("alice")
  expect(state.singleValue).toBe("alice")
})

test("renders a controlled number input with its label and description", () => {
  const markup = renderToStaticMarkup(
    createElement(TemplateVariableFields, {
      values: { fee: 12.5 },
      variables: [
        {
          key: "fee",
          label: "Entry fee",
          type: "number",
          required: true,
          defaultValue: null,
          description: "Enter the amount in euro.",
          teamName: null,
        },
      ],
      onChange: state.onChange,
    })
  )

  expect(markup).toContain("Entry fee")
  expect(markup).toContain("Enter the amount in euro.")
  expect(markup).toContain('type="number"')
  expect(markup).toContain('step="any"')
  expect(markup).toContain('value="12.5"')
})
