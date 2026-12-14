'use client'
import { useEffect, useState } from 'react'
import { relationshipId } from '@/lib/live-editor/relationships'
import { useLiveEmailResourceScope, liveEmailOptionsURL } from './LiveEmailResourceContext'
import { FormBlockPreview } from '../form/FormBlockPreview'

type PreviewForm = {
  id: string
  title?: string
  submitButtonLabel?: string
  fields?: Array<Record<string, unknown>>
}
export function LinkedFormPreview({
  value,
  placement = {},
}: {
  value: unknown
  placement?: Record<string, unknown>
}) {
  const { apiURL } = useLiveEmailResourceScope()
  const id = relationshipId(value)
  const [resource, set] = useState<PreviewForm>()
  useEffect(() => {
    if (!apiURL || !id) return
    const controller = new AbortController()
    let seq = 0
    const refresh = async () => {
      const ticket = ++seq
      const params = new URLSearchParams({ collection: 'forms', ids: id })
      try {
        const response = await fetch(liveEmailOptionsURL(apiURL, params), {
          signal: controller.signal,
          cache: 'no-store',
        })
        if (!response.ok) return
        const data = await response.json()
        if (!controller.signal.aborted && ticket === seq) set(data.options?.[0]?.resource)
      } catch {
        /* Retain the current snapshot when offline. */
      }
    }
    void refresh()
    window.addEventListener('live-form-updated', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('live-form-updated', refresh)
    }
  }, [apiURL, id])
  const form = resource?.id === id ? resource : (value as PreviewForm)
  const rule = (f: Record<string, unknown>) =>
    Array.isArray(placement.fieldStyles) && placement.fieldStyles.find((r) => r?.keyName === f.name)
  const step = (f: Record<string, unknown>) => rule(f)?.step || 'Details'
  const steps =
    placement.arrangement === 'steps' ? Array.from(new Set(form?.fields?.map(step))) : []
  return (
    <div aria-label="Form preview" inert>
      {form?.fields?.length ? (
        <>
          {steps.length > 0 && (
            <p>
              Step 1 of {steps.length} · {steps[0]}
            </p>
          )}
          <div
            data-form-grid
            style={{ display: 'grid', gridTemplateColumns: 'repeat(12,minmax(0,1fr))' }}
          >
            {form.fields
              .filter((f) => !steps.length || step(f) === steps[0])
              .map((f, i) => (
                <div
                  key={String(f.id ?? i)}
                  style={{
                    gridColumn:
                      'span ' +
                      Math.max(
                        1,
                        Math.min(
                          12,
                          (
                            { full: 12, half: 6, third: 4, 'two-thirds': 8 } as Record<
                              string,
                              number
                            >
                          )[rule(f)?.span] ||
                            Number(rule(f)?.span) ||
                            Math.round((Number(f.width) || 100) * 0.12),
                        ),
                      ),
                  }}
                >
                  <FormBlockPreview blockType={String(f.blockType)} props={f} />
                </div>
              ))}
          </div>
          <div data-actions>
            <button type="submit" disabled>
              {steps.length > 1
                ? 'Continue'
                : String(placement.submitLabel || form.submitButtonLabel || 'Submit')}
            </button>
          </div>
        </>
      ) : (
        form?.title || 'Linked form'
      )}
    </div>
  )
}
