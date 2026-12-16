import { describe, expect, it } from 'vitest'

import { checkboxOptionIsDisabled, toggleCheckboxOption, writeInFieldName } from './checkboxGroup'
import { validateCheckboxGroupSettings, validateCheckboxGroupSubmission } from './validateCheckboxGroups'

const taxes = { label: 'State taxes', value: 'taxes' }
const groceries = { label: 'Groceries, including produce', value: 'groceries, including produce' }
const unsure = { label: 'Not sure', value: 'unsure', exclusive: true }
const other = { label: 'Other', value: 'other', writeIn: true }
const options = [taxes, groceries, unsure, other]
const group = { blockType: 'checkbox-group', name: 'expenses', label: 'Expenses', maxSelections: 2, options }
const answer = (value: unknown) => ({ field: group.name, value })
const writeIn = (value: unknown) => ({ field: writeInFieldName(group.name), value })
const validate = (...entries: ReturnType<typeof answer>[]) => validateCheckboxGroupSubmission([group], entries)

describe('checkbox group rules', () => {
  it('caps ordinary selections while allowing exclusive answers to replace and be replaced', () => {
    const atLimit = [taxes.value, groceries.value]
    expect(checkboxOptionIsDisabled(atLimit, other, group)).toBe(true)
    expect(checkboxOptionIsDisabled(atLimit, unsure, group)).toBe(false)
    expect(checkboxOptionIsDisabled(atLimit, taxes, group)).toBe(false)
    expect(toggleCheckboxOption(atLimit, other, true, group)).toEqual(atLimit)
    expect(toggleCheckboxOption(atLimit, unsure, true, group)).toEqual([unsure.value])
    expect(checkboxOptionIsDisabled([unsure.value], other, { ...group, maxSelections: 1 })).toBe(false)
    expect(toggleCheckboxOption([unsure.value], other, true, group)).toEqual([other.value])
    expect(toggleCheckboxOption(atLimit, taxes, false, group)).toEqual([groceries.value])
  })

  it('validates both public JSON submissions and native form arrays', () => {
    expect(validate(answer(JSON.stringify([taxes.value, groceries.value])))).toBeUndefined()
    expect(validate(answer([taxes.value, groceries.value]))).toBeUndefined()
    expect(validate(answer([taxes.value, groceries.value, other.value]))).toContain('up to 2')
    expect(validate(answer([taxes.value, unsure.value]))).toContain('by itself')
    expect(validate(answer(['unknown']))).toContain('valid options')
    expect(validate(answer([taxes.value, taxes.value]))).toContain('valid options')
    expect(validate(answer([taxes.value]), answer([groceries.value]))).toContain('valid options')
    expect(validate(answer({ value: taxes.value }))).toContain('valid options')
  })

  it('accepts an optional blank group and requires text only when the write-in is selected', () => {
    expect(validate()).toBeUndefined()
    expect(validateCheckboxGroupSubmission([{ ...group, required: true }], [])).toContain('Choose an option')
    expect(validate(answer([other.value]), writeIn('  childcare  '))).toBeUndefined()
    expect(validate(answer([other.value]))).toContain('Enter a write-in')
    expect(validate(answer([other.value]), writeIn('  '))).toContain('Enter a write-in')
    expect(validate(answer([other.value]), writeIn('x'.repeat(501)))).toContain('500 characters')
    expect(validate(answer([taxes.value]), writeIn('childcare'))).toContain('to include a write-in')
  })

  it('checks new settings and preserves validation behavior for old unconfigured groups', () => {
    expect(validateCheckboxGroupSettings([group])).toBeUndefined()
    expect(validateCheckboxGroupSettings([{ ...group, maxSelections: 1.5 }])).toContain('whole number')
    expect(validateCheckboxGroupSettings([{ ...group, options: [other, { ...taxes, writeIn: true }] }]))
      .toContain('only one')
    expect(validateCheckboxGroupSettings([group, { blockType: 'text', name: writeInFieldName(group.name) }]))
      .toContain('conflicts')
    const legacy = { ...group, maxSelections: undefined, options: [taxes, groceries] }
    expect(validateCheckboxGroupSubmission([legacy], [answer('taxes,groceries')])).toBeUndefined()
  })
})
