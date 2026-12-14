# Maintaining a designed page

Select a section and open **Edit**. Shared page values come first. Use them for facts such as a deadline, a phone number or a dollar amount that appears in several places. Section controls expose the settings the designer pinned. Search **Section content** to edit an individual heading, a link destination, a photo, a chart or a question. Advanced settings contain the raw section structure.

An image can start with a placeholder label, shape and colors. Choose a library image in the same element to replace it. Clear the image to restore the placeholder. A placeholder is visible on a published page, so check for temporary labels before publishing.

Changing a form's field labels, choices or required flags changes that form everywhere. Styling a form placement only affects the current page. Use the website preview to check the real form. The editor canvas is a non-submitting approximation.

## Authoring through WebMCP or Design

Read the current document and the design guide first. Use the section element catalog to inspect a specific block before writing. Use the current revision for each change. To add a placeholder and a single editable deadline, pass the following section to `live_editor_design_section`.

```json
{
  "title": "Application deadline",
  "facts": [{"keyName":"deadline","label":"Closing date","value":"June 1"}],
  "markup": "<section style='display:grid;grid-template-columns:1fr 1fr;gap:2rem' style-mobile='gap:1rem'><div><wg-heading ref='heading'>Apply by {{page.deadline}}</wg-heading><wg-button ref='apply' href='#application'>Apply</wg-button></div><wg-image ref='cover' placeholder='Community center' ratio='4/3'/></section>",
  "controls": [
    {"label":"Button destination","target":{"block":"apply","field":"url"}},
    {"label":"Cover photo","target":{"block":"cover","field":"image"}}
  ]
}
```

Use each key once per page. If two sections define the same key, the first wins. Shared references work in display text and do not rewrite links, expressions, styles or identifiers. Links to a section require a matching anchor.

Use `live_editor_find_forms` to get the stable names and current updatedAt. Use `live_editor_create_form` for a new site form, or `live_editor_edit_form` with formId and expectedUpdatedAt to patch an existing one. These operations persist immediately, outside page undo. The following example is a native element for a JSON design field. Substitute the returned form ID and actual field name.

```json
{
  "blockType":"sectionForm",
  "form":"FORM_ID",
  "appearance":"outline",
  "density":"roomy",
  "radius":"12",
  "accent":"#000042",
  "buttonText":"#FFFFFF",
  "buttonWidth":"full",
  "fieldStyles":[{"keyName":"email","span":"full","surface":"#F1F5F9"}]
}
```

Use `live_editor_batch` for up to 24 local commands in one undo step. A failed command leaves the whole batch unapplied. Use `redesign_section` with an existing blockId and a new layout containing the same named fields to keep the underlying content. Keep any anchors used by controls. Use diagnostics for a first pass and the staged site preview for definitive review. Contrast is estimated for opaque, solid backgrounds only.

## Rollout

Deploy the matching public renderer before enabling the CMS changes. Existing layouts do not acquire new shared values until authored. The assistant requests gpt-6.3-astra with high reasoning and priority service. Verify account availability before rollout. Image generation uses OPENAI_API_KEY and optionally DESIGN_IMAGE_MODEL. Generating and uploading images writes to the current site's library. No keys are needed for placeholders.

The map uses a [generalized Connecticut state outline](https://github.com/PublicaMundi/MappingAPI/blob/master/data/geojson/us-states.json). Add latitude and longitude to each location. It is not a district boundary or address lookup.
