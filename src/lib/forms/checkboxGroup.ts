export const WRITE_IN_MAX_LENGTH = 500

export type CheckboxGroupOption = {
  label: string
  value: string
  exclusive?: boolean | null
  writeIn?: boolean | null
}

export type CheckboxGroupRules = {
  maxSelections?: number | null
  options?: CheckboxGroupOption[] | null
}

export const writeInFieldName = (name: string) => `${name}__other`

export function toggleCheckboxOption(
  selected: string[],
  option: CheckboxGroupOption,
  checked: boolean,
  { maxSelections, options }: CheckboxGroupRules,
): string[] {
  if (!checked) return selected.filter((value) => value !== option.value)
  if (selected.includes(option.value)) return selected
  if (option.exclusive) return [option.value]

  const ordinary = selected.filter(
    (value) => !options?.some((item) => item.value === value && item.exclusive),
  )
  return maxSelections && ordinary.length >= maxSelections
    ? selected
    : [...ordinary, option.value]
}

export function checkboxOptionIsDisabled(
  selected: string[],
  option: CheckboxGroupOption,
  { maxSelections, options }: CheckboxGroupRules,
) {
  return Boolean(
    maxSelections &&
      selected.length >= maxSelections &&
      !selected.includes(option.value) &&
      !option.exclusive &&
      !options?.some((item) => item.exclusive && selected.includes(item.value)),
  )
}
