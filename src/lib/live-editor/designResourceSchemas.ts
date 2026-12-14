import { z } from 'zod-v4'
const shortText = z.string().trim().min(1).max(160)
const gallery = z.strictObject({
  query: z.string().max(150).optional(),
  page: z.number().int().min(1).max(10_000).optional(),
  mediaId: z.string().min(1).max(100).optional(),
})
const searchForms = z.strictObject({
  query: z.string().max(150).optional(),
  page: z.number().int().min(1).max(10_000).optional(),
})
const field = z.strictObject({
  type: z.enum([
    'text',
    'email',
    'textarea',
    'number',
    'checkbox',
    'select',
    'radio',
    'checkbox-group',
  ]),
  label: shortText,
  required: z.boolean().optional(),
  width: z.enum(['full', 'half']).optional(),
  options: z.array(shortText).min(1).max(40).optional(),
})
const newForm = z.strictObject({
  title: shortText,
  submitButtonLabel: shortText,
  confirmationMessage: z.string().trim().min(1).max(1_000),
  fields: z.array(field).min(1).max(30),
})

export const editForm = z.strictObject({
  formId: shortText,
  expectedUpdatedAt: shortText,
  title: shortText.optional(),
  submitButtonLabel: shortText.optional(),
  confirmationMessage: z.string().trim().min(1).max(1000).optional(),
  changes: z
    .array(
      z.strictObject({
        name: shortText,
        label: shortText.optional(),
        required: z.boolean().optional(),
        width: z.enum(['full', 'half']).optional(),
        options: field.shape.options,
      }),
    )
    .max(40)
    .optional(),
  append: z.array(field).max(30).optional(),
})
export const generateImage = z.strictObject({
  prompt: z.string().trim().min(1).max(2400),
  alt: shortText,
  size: z.enum(['1024x1024', '1536x1024', '1024x1536']),
})
export const remoteImage=z.strictObject({url:z.string().max(2048).url(),alt:shortText})
export const designResourceDefinitions = [
 {name:'live_editor_import_image',title:'Importing approved artwork',schema:remoteImage,description:'Import an approved public HTTPS image directly into this site media library. Direct PNG, JPEG, WebP or SVG only, no redirects. SVG is rasterized. Returns mediaId for sectionImage.'},
  {
    name: 'live_editor_edit_form',
    title: 'Editing a shared form',
    schema: editForm,
    description:
      'Immediately updates a shared form everywhere. Only when requested. Find forms first for formId, updatedAt and stable names. Send expectedUpdatedAt. Patch fields by name or append new ones. Changes to options replace that choice list. Does not change recipients. Place with sectionForm.form.',
  },
  {
    name: 'live_editor_generate_image',
    title: 'Generating a site image',
    schema: generateImage,
    description:
      'For explicitly requested artwork only. Generates a paid image and saves to this site immediately. Use sectionImage.placeholder for mockups instead.',
  },
  {
    name: 'live_editor_browse_gallery',
    title: 'Inspecting site gallery images',
    schema: gallery,
    description:
      'See actual pictures from the current site gallery, with each thumbnail paired with its media ID, alt text and dimensions. Browse six at a time by page, search filename or alt text with query, or inspect one mediaId at larger size. Use the chosen ID for a native sectionImage or sectionGallery.',
  },
  {
    name: 'live_editor_find_forms',
    title: 'Checking available forms',
    schema: searchForms,
    description:
      'Find existing forms on this site by optional title query and page. Returns editable form IDs with their actual input labels, types, required flags and submit button. Use one if it matches the requested form.',
  },
  {
    name: 'live_editor_create_form',
    title: 'Creating a reusable form',
    schema: newForm,
    description:
      'Create a real, reusable Payload form for the current site when a user requests a form. The form is saved in Forms immediately. Provide title, submitButtonLabel, confirmationMessage and ordered fields. Each field takes its type, label, optional required and width (full or half). Select, radio and checkbox-group require distinct option labels. Returns the ID for sectionForm.form. A matching existing form can be reused.',
  },
]

export { gallery, newForm, searchForms }
