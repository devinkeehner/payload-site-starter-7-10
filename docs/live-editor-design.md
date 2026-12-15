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

Deploy the matching public renderer before enabling the CMS changes. Existing layouts do not acquire new shared values until authored. Design chat defaults to Astra 6.3. The model picker switches between Astra 6.3, Sol 6.2, Terra 6.1 and Luna 6 for the next message, preserving history and remembering the selection in this browser. All request high reasoning and priority service. Reply times include tool calls. Verify account availability before rollout. Image generation uses OPENAI_API_KEY and optionally DESIGN_IMAGE_MODEL. Generating and uploading images writes to the current site's library. No keys are needed for placeholders.

The map uses a [generalized Connecticut state outline](https://github.com/PublicaMundi/MappingAPI/blob/master/data/geojson/us-states.json). Add latitude and longitude to each location. It is not a district boundary or address lookup.

## Interactive layouts

Set pageTemplate on the first composable section with set_field. Choose standalone for a microsite with its own navigation. Use noBanner, noHeader or noFooter to omit just one part of the site template. Other pages retain site defaults. Keep sticky sectionNavigation in its own section. Group related links with category. Use floating for a compact call to action.

Use a distinct channel name per sectionChoices or sectionSlider. Results and conditional nodes can read that channel across the page. Selection state lasts for this visit. Review only reveals follow-up content. It does not transmit the choices or submit a form.

```json
{
  "title":"Budget allocation",
  "layout":{"tag":"section","children":[
    {"field":"options"},
    {"field":"remaining"},
    {"field":"summary","when":{"channel":"relief","test":"review"}}
  ]},
  "fields":[
    {"name":"options","element":{"blockType":"sectionChoices","title":"Choose tax relief","channel":"relief","limit":"320000000","items":[
      {"keyName":"small","label":"$1K child deduction","category":"Income","group":"child","value":"22500000"},
      {"keyName":"large","label":"$2K child deduction","category":"Income","group":"child","value":"45000000"}
    ]}},
    {"name":"remaining","element":{"blockType":"sectionSelection","channel":"relief","title":"Remaining","mode":"balance"}},
    {"name":"summary","element":{"blockType":"sectionSelection","channel":"relief","title":"Your plan","mode":"list"}}
  ],
  "controls":[
    {"label":"Budget","target":{"block":"options","field":"limit"}},
    {"label":"Deductions","target":{"block":"options","field":"items","rowFields":["label","value"]}}
  ]
}
```

Keep choice keys unique and stable. A shared group replaces the prior choice in that group. Other visibility tests include any, empty, selected with choice, and atLeast with a numeric threshold. Keep the control outside the conditional region. The editor exposes hidden content for editing. Check interactions in the website preview.

Use sectionPlaylist for YouTube clips, sectionComparison for a chart and table built from the same figures, and sectionPanel for a dialog, drawer, popover, tooltip, command list, carousel or toggle. Use a unique period and series pair in each chart row. Use sectionForm with arrangement inline or steps. The fieldStyles rows can set span from 1 through 12 and a step label. Steps follow first appearance in the form. Use submitLabel and submitAlign on the placement.

Use live_editor_import_image for approved public HTTPS images. Direct links only. SVGs become PNGs. Use sectionImage fit and focusX/focusY percentages with a ratio or background.

Run live_editor_review_layout on desktop and mobile. It reports field dimensions and overflow. Optional repair with expectedRevision applies up to 24 collapsed-field width fixes as one undo step. Recheck in both views. For a public reference, configure DESIGN_REFERENCE_CAPTURE_URL and DESIGN_REFERENCE_CAPTURE_TOKEN. The remote service receives the reference URL and viewport only. The CMS compares the top screenshots locally. A low color difference does not establish that text, links or interactions match.

### Design chat caching and cost estimates

The shared manual uses a 12-hour explicit breakpoint. The user message keeps its explicit boundary, and implicit 30-minute caching advances through subsequent tool outputs. A cache hit requires an identical prefix. Replacing a stale result can cause a one-time rewrite of the following context. The replay filter only changes the next model request. It retains the original draft, undo records, user references, distinct viewports, latest successful reads and failed actions.

Each new response stores a USD estimate using reported Fast or Standard usage, including both cache write lifetimes, output (including reasoning) and web searches. The expandable estimate excludes separately generated images, discounts, and unreported provider charges. Interrupted runs may have partial usage. Older messages have no inferred cost. Maintain rates in designUsage.ts against https://developers.openai.com/api/docs/pricing. Render logs emit aggregate numeric usage per turn without prompts or images.
