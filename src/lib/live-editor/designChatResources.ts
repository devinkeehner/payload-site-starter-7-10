import { createHash } from 'node:crypto'
import type { ToolCallOutputContent } from '@openai/agents'
import type { PayloadRequest, Where } from 'payload'
import { z } from 'zod-v4'
import type { Form } from '@/payload-types'
import { slugifyFieldName } from '@/lib/puck/converters'
import { canAccessCollection } from '@/lib/access/roles'
import { relationshipID, LiveEditorAccessError } from './emailAccess'
import { NativeDraftError } from './emailDraft'
import { createLexicalValueFromText, getPlainTextFromLexical } from './lexical'
import { assertSiteLibraryAccess, browseSiteGallery } from './siteGallery'

import { importArtwork } from './importImage'
import { remoteImage, editForm, generateImage, gallery, newForm, searchForms } from './designResourceSchemas'
import { loadEditorForm, saveEditorForm } from './formService'
import { formFieldsToEditorLayout } from './formDocument'
export { designResourceDefinitions } from './designResourceSchemas'

type Field = NonNullable<Form['fields']>[number]
type FormSummary = Partial<Pick<Form, 'updatedAt'>> &
  Pick<Form, 'title' | 'id' | 'submitButtonLabel' | 'fields'>
function describeForm(form: FormSummary) {
  return {
    formId: form.id,
    updatedAt: form.updatedAt,
    title: form.title,
    submitButtonLabel: form.submitButtonLabel,
    fields: (form.fields || []).map((field) => ({
      type: field.blockType,
      ...('name' in field
        ? {
            name: field.name,
            label: field.label,
            required: Boolean(field.required),
            width: field.width || 100,
          }
        : {}),
      ...('options' in field ? { options: field.options?.map((item) => item.label) } : {}),
    })),
  }
}

const formSelect = {
  updatedAt: true,
  tenant: true,
  title: true,
  submitButtonLabel: true,
  fields: true,
} as const
async function findForms(req: PayloadRequest, tenant: string, input: z.infer<typeof searchForms>) {
  const and: Where[] = [{ tenant: { equals: tenant } }]
  if (input.query?.trim()) and.push({ title: { like: input.query.trim() } })
  const result = await req.payload.find({
    collection: 'forms',
    where: { and },
    depth: 0,
    req,
    overrideAccess: false,
    select: formSelect,
    page: input.page || 1,
    limit: 10,
    sort: '-createdAt',
  })
  return {
    forms: result.docs.filter((form) => relationshipID(form.tenant) === tenant).map(describeForm),
    nextPage: result.nextPage,
  }
}

function buildFields(inputs: z.infer<typeof newForm>['fields'], reserved: string[] = []): Field[] {
  const names = new Set<string>([
    ...reserved,
    ...Object.getOwnPropertyNames(Object.prototype),
    'prototype',
    'companyWebsite',
    'turnstileToken',
  ])
  return inputs.map((input, index) => {
    const base = slugifyFieldName(input.label, 'field' + (index + 1))
    let name = base
    for (let suffix = 2; names.has(name); suffix++) name = base + suffix
    names.add(name)
    const common = {
      name,
      label: input.label,
      width: input.width === 'half' ? 50 : 100,
      required: input.required === true,
    }
    if (input.type === 'select' || input.type === 'radio' || input.type === 'checkbox-group') {
      if (!input.options?.length || new Set(input.options).size !== input.options.length) {
        throw new NativeDraftError('Give each choice field a list of distinct options.')
      }
      return {
        ...common,
        blockType: input.type,
        options: input.options.map((label) => ({ label, value: label })),
      }
    }
    if (input.options)
      throw new NativeDraftError('Options belong on select, radio or checkbox-group fields.')
    return { ...common, blockType: input.type }
  })
}

async function createForm(req: PayloadRequest, tenant: string, data: z.infer<typeof newForm>) {
  const fields = buildFields(data.fields)
  const lookup = () =>
    req.payload.find({
      collection: 'forms',
      depth: 0,
      overrideAccess: false,
      req,
      where: { and: [{ tenant: { equals: tenant } }, { title: { equals: data.title } }] },
      limit: 10,
      select: { ...formSelect, confirmationType: true, confirmationMessage: true },
    })
  const confirmationMessage = { ...createLexicalValueFromText(data.confirmationMessage) }
  const confirmationText = getPlainTextFromLexical(confirmationMessage)
  async function matching() {
    const current = (await lookup()).docs.filter((form) => relationshipID(form.tenant) === tenant)
    if (!current.length) return null
    const expected = { title: data.title, fields, submitButtonLabel: data.submitButtonLabel }
    const shape = (form: FormSummary) =>
      JSON.stringify({ ...describeForm(form), updatedAt: undefined, formId: undefined })
    const existing = current.find(
      (form) =>
        shape(form) === shape({ ...form, ...expected }) &&
        form.confirmationType === 'message' &&
        getPlainTextFromLexical(form.confirmationMessage) === confirmationText,
    )
    if (!existing)
      throw new NativeDraftError(
        'This site already has a different form with that title. Inspect it with live_editor_find_forms or give the new form a more specific title.',
      )
    return { ...describeForm(existing), created: false }
  }
  const existing = await matching()
  if (existing) return existing
  const key = createHash('sha256')
    .update(JSON.stringify([tenant, data.title, fields, data.submitButtonLabel, confirmationText]))
    .digest('hex')
  try {
    const form = await req.payload.create({
      collection: 'forms',
      overrideAccess: false,
      depth: 0,
      req,
      context: { ...req.context, designChatFormKey: key },
      data: {
        tenant,
        title: data.title,
        fields,
        submitButtonLabel: data.submitButtonLabel,
        confirmationType: 'message',
        confirmationMessage,
        enableHoneypot: true,
        emails: [],
        designChatFormKey: key,
      },
    })
    return { ...describeForm(form), created: true }
  } catch (error) {
    // A second chat may have created the same form between our read and insert.
    const concurrent = await matching()
    if (concurrent) return concurrent
    throw error
  }
}

export type DesignResourceContext = { req: PayloadRequest; tenantId: string | null }
export async function runDesignResource(
  context: DesignResourceContext,
  name: string,
  args: unknown,
  signal?: AbortSignal,
): Promise<string | ToolCallOutputContent[]> {
  const { req, tenantId } = context
  assertSiteLibraryAccess(req, tenantId)
  signal?.throwIfAborted()
  if (name === 'live_editor_browse_gallery')
    return browseSiteGallery(req, tenantId, gallery.parse(args), signal)
  if (name === 'live_editor_import_image') {
    if (!canAccessCollection(req.user, 'media')) throw new LiveEditorAccessError('Media access required.', 403)
    const {url,alt}=remoteImage.parse(args)
    const data=await importArtwork(url,signal)
    signal?.throwIfAborted()
    const image=await req.payload.create({collection:'media',req,overrideAccess:false,data:{tenant:tenantId,alt},file:{data,mimetype:'image/png',size:data.length,name:'design-'+crypto.randomUUID()+'.png'}})
    return JSON.stringify({mediaId:image.id,alt})
  }
  if (name === 'live_editor_generate_image') {
    if (!canAccessCollection(req.user, 'media'))
      throw new LiveEditorAccessError('Media access required.', 403)
    const { prompt, alt, size } = generateImage.parse(args)
    const key = process.env.OPENAI_API_KEY
    if (!key) throw new NativeDraftError('Image generation is not configured.')
    const response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      signal,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.DESIGN_IMAGE_MODEL || 'gpt-image-1',
        size,
        prompt,
        n: 1,
        output_format: 'png',
      }),
    })
    if (!response.ok) throw new NativeDraftError('Image generation failed. No image was saved.')
    const encoded = (await response.json()).data?.[0]?.b64_json
    if (typeof encoded !== 'string' || encoded.length > 14_000_000)
      throw new NativeDraftError('Missing or oversized image.')
    const data = Buffer.from(encoded, 'base64')
    if (data.length < 8 || data.length > 10485760 || data.readUInt32BE(0) !== 0x89504e47)
      throw new NativeDraftError('Expected a PNG under 10 MB.')
    signal?.throwIfAborted()
    const image = await req.payload.create({
      collection: 'media',
      req,
      overrideAccess: false,
      data: { tenant: tenantId, alt },
      file: {
        data,
        mimetype: 'image/png',
        size: data.length,
        name: 'design-' + crypto.randomUUID() + '.png',
      },
    })
    return JSON.stringify({ mediaId: image.id, alt })
  }
  if (!canAccessCollection(req.user, 'forms'))
    throw new LiveEditorAccessError('Your account cannot access forms.', 403)
  if (name === 'live_editor_edit_form') {
    const { formId, expectedUpdatedAt, changes, append, confirmationMessage, ...patch } =
      editForm.parse(args)
    const current = await loadEditorForm(req, formId, 0)
    if (relationshipID(current.tenant) !== tenantId)
      throw new LiveEditorAccessError('Choose a form on this site.', 403)
    const fields = structuredClone(current.fields ?? [])
    for (const { name, options, width, ...data } of changes ?? []) {
      const item = fields.find((f) => 'name' in f && f.name === name)
      if (!item) throw new NativeDraftError('Unknown form field ' + name)
      Object.assign(item, data, width ? { width: width === 'half' ? 50 : 100 } : {})
      if (options) {
        if (!('options' in item) || new Set(options).size !== options.length)
          throw new NativeDraftError('Use distinct choices on a choice field.')
        Object.assign(item, {
          options: options.map(
            (label) => item.options?.find((o) => o.label === label) ?? { label, value: label },
          ),
        })
      }
    }
    if (append?.length)
      fields.push(
        ...buildFields(
          append,
          fields.flatMap((f) => ('name' in f ? [f.name] : [])),
        ),
      )
    const { form } = await saveEditorForm(req, formId, {
      expectedUpdatedAt,
      form: {
        ...patch,
        ...(changes?.length || append?.length ? { layout: formFieldsToEditorLayout(fields) } : {}),
        ...(confirmationMessage
          ? {
              confirmationType: 'message',
              confirmationMessage: createLexicalValueFromText(confirmationMessage),
            }
          : {}),
      },
    })
    return JSON.stringify({ formId, updatedAt: form.updatedAt, title: form.title })
  }
  if (name === 'live_editor_find_forms')
    return JSON.stringify(await findForms(req, tenantId, searchForms.parse(args)))
  if (name === 'live_editor_create_form')
    return JSON.stringify(await createForm(req, tenantId, newForm.parse(args)))
  throw new NativeDraftError('Unknown site resource tool.')
}
