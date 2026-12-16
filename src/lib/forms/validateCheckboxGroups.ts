import {
  WRITE_IN_MAX_LENGTH,
  writeInFieldName,
  type CheckboxGroupRules,
} from './checkboxGroup'

type FormField = { blockType: string; name?: string | null; label?: string | null; required?: boolean | null }
type FormFields = Array<FormField & CheckboxGroupRules>
type SubmissionEntry = { field?: string; value?: unknown }

export function validateCheckboxGroupSettings(fields: FormFields) {
  const names = new Set(fields.map((field) => field?.name))
  for (const field of fields) {
    if (field?.blockType !== 'checkbox-group') continue
    const { maxSelections, name } = field
    const options = Array.isArray(field.options) ? field.options : []
    const writeIns = options.filter((option) => option?.writeIn)
    const label = field.label || name

    if (maxSelections != null && (!Number.isInteger(maxSelections) || maxSelections < 1)) {
      return `Enter a positive whole number for the maximum selections in “${label}”.`
    }
    if (writeIns.length > 1) return `Enable a write-in on only one option in “${label}”.`
    if (name && writeIns.length && names.has(writeInFieldName(name))) {
      return `The write-in for “${label}” conflicts with the field named “${writeInFieldName(name)}”.`
    }
    if (maxSelections != null || writeIns.length || options.some((option) => option?.exclusive)) {
      if (name && fields.some((other) => other !== field && other?.name === name)) {
        return `Use a unique submission name for “${label}”.`
      }
      const values = options.map((option) => option?.value)
      if (values.some((value) => typeof value !== 'string' || !value.trim()) || new Set(values).size !== values.length) {
        return `Use a distinct value for each option in “${label}”.`
      }
    }
  }
}

function readSelections(value: unknown): unknown {
  if (value === undefined || value === '') return []
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

export function validateCheckboxGroupSubmission(fields: FormFields, entries: SubmissionEntry[]) {
  for (const field of fields) {
    if (field.blockType !== 'checkbox-group' || !field.name) continue
    const options = field.options ?? []
    const writeIn = options.find((option) => option.writeIn)
    if (field.maxSelections == null && !writeIn && !options.some((option) => option.exclusive)) continue

    const answers = entries.filter((entry) => entry?.field === field.name)
    const selected = readSelections(answers[0]?.value)
    const label = field.label || field.name
    if (
      answers.length > 1 ||
      !Array.isArray(selected) ||
      selected.some((value) => !options.some((option) => option.value === value)) ||
      new Set(selected).size !== selected.length
    ) {
      return `Choose valid options for “${label}”.`
    }
    if (field.required && !selected.length) return `Choose an option for “${label}”.`
    if (field.maxSelections != null && selected.length > field.maxSelections) {
      return `Choose up to ${field.maxSelections} options for “${label}”.`
    }
    const exclusive = options.find((option) => option.exclusive && selected.includes(option.value))
    if (exclusive && selected.length > 1) {
      return `Choose “${exclusive.label}” by itself for “${label}”.`
    }
    if (!writeIn) continue

    const writeInKey = writeInFieldName(field.name)
    const writeIns = entries.filter((entry) => entry?.field === writeInKey)
    if (!selected.includes(writeIn.value)) {
      if (writeIns.length) return `Select “${writeIn.label}” to include a write-in for “${label}”.`
      continue
    }
    const text = writeIns[0]?.value
    if (writeIns.length !== 1 || typeof text !== 'string' || !text.trim()) {
      return `Enter a write-in for “${label}”.`
    }
    if (text.length > WRITE_IN_MAX_LENGTH) {
      return `Keep your write-in for “${label}” to ${WRITE_IN_MAX_LENGTH} characters or fewer.`
    }
  }
}
