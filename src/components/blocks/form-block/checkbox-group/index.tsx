import type { Control, FieldErrorsImpl } from 'react-hook-form'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  checkboxOptionIsDisabled,
  toggleCheckboxOption,
  WRITE_IN_MAX_LENGTH,
  writeInFieldName,
  type CheckboxGroupRules,
} from '@/lib/forms/checkboxGroup'
import React from 'react'
import { Controller } from 'react-hook-form'

import { Error } from '../error'
import { Width } from '../width'

interface CheckboxGroupField extends CheckboxGroupRules {
  blockName?: string
  blockType: 'checkbox-group'
  defaultValue?: string[]
  label?: string
  name: string
  required?: boolean
  width?: number
}

export const CheckboxGroup: React.FC<
  CheckboxGroupField & {
    control: Control
    errors: Partial<FieldErrorsImpl>
  }
> = ({ name, control, errors, label, options, maxSelections, required, width }) => {
  const group = { options, maxSelections }
  const otherName = writeInFieldName(name)
  return (
    <Width width={width}>
      <Label className="mb-2" id={name}>
        {label}
        {required && (
          <span className="required">
            * <span className="sr-only">(required)</span>
          </span>
        )}
      </Label>
      {maxSelections && <p className="mb-2 text-sm">Select up to {maxSelections}.</p>}
      <Controller
        control={control}
        defaultValue={[]}
        name={name}
        render={({ field: { onChange, value } }) => (
          <div role="group" aria-labelledby={name} className="flex flex-col space-y-2">
            {options?.map((option) => {
              const selected: string[] = Array.isArray(value) ? value : []
              const checked = selected.includes(option.value)
              const optionId = `${name}-${option.value}`
              return (
                <div key={option.value}>
                  <label htmlFor={optionId} className="flex items-center space-x-2">
                    <Checkbox
                      id={optionId}
                      checked={checked}
                      disabled={checkboxOptionIsDisabled(selected, option, group)}
                      onCheckedChange={(isChecked) =>
                        onChange(toggleCheckboxOption(selected, option, isChecked === true, group))
                      }
                    />
                    <span>{option.label}{option.exclusive ? ' (select by itself)' : ''}</span>
                  </label>
                  {option.writeIn && checked && (
                    <Controller
                      name={otherName}
                      control={control}
                      shouldUnregister
                      defaultValue=""
                      rules={{ validate: (text: string) => Boolean(text.trim()) }}
                      render={({ field }) => (
                        <div className="ml-6 mt-2">
                          <Label htmlFor={otherName}>Please specify</Label>
                          <Input {...field} id={otherName} maxLength={WRITE_IN_MAX_LENGTH} required />
                          {errors[otherName] && <Error />}
                        </div>
                      )}
                    />
                  )}
                </div>
              )
            })}
          </div>
        )}
        rules={{ required }}
      />
      {errors[name] && <Error />}
    </Width>
  )
}
