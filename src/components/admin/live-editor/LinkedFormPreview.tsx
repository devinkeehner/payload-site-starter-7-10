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
export function LinkedFormPreview({ value }: { value: unknown }) {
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
  return (
    <div aria-label="Form preview" inert>
      {form?.fields?.length ? (
        <>
          <div
            data-form-grid
            style={{ display: 'grid', gridTemplateColumns: 'repeat(12,minmax(0,1fr))' }}
          >
            {form.fields.map((f, i) => (
              <div
                key={String(f.id ?? i)}
                style={{
                  gridColumn:
                    'span ' +
                    Math.max(1, Math.min(12, Math.round((Number(f.width) || 100) * 0.12))),
                }}
              >
                <FormBlockPreview blockType={String(f.blockType)} props={f} />
              </div>
            ))}
          </div>
          <button type="submit" disabled>
            {form.submitButtonLabel || 'Submit'}
          </button>
        </>
      ) : (
        form?.title || 'Linked form'
      )}
    </div>
  )
}
