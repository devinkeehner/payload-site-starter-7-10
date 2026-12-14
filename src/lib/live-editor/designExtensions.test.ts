import { expect, it, vi } from 'vitest'
import { getPageBuilderSchema } from '@/lib/puck/schema'
import { calculate } from '@/components/blocks/composable-section/arithmetic'
import { buildDesignedSection, buildPageSection } from './pageSections'
import { createUnsteadyAgentTools } from './siteTools'
import { designChatToolDefinitions } from './designChatTools'
import type { EditorAgentState } from './agent'

const schemas = getPageBuilderSchema()
const markup =
  '<section style="background-image:linear-gradient(90deg,#000042,#a71e22);border-left:2px solid red" style-mobile="font-size:clamp(16px,5vw,32px)" reveal="fadeUp"><wg-image ref="portrait" placeholder="Portrait" ratio="4/3" style-hover="transform:scale(1.02)"/></section>'
it('builds a replaceable placeholder and accepts responsive style and motion', () => {
  const section = buildDesignedSection({ title: 'Intro', markup }, schemas)
  expect(section.children).toMatchObject([{ placeholder: 'Portrait', ratio: '4/3' }])
  expect(section.design).toMatchObject({
    animation: { effect: 'fadeUp' },
    responsive: { mobile: { fontSize: 'clamp(16px,5vw,32px)' } },
  })
  expect(() =>
    buildDesignedSection(
      { title: 'Intro', markup: markup.replace('scale(1.02)', 'url(x)') },
      schemas,
    ),
  ).toThrow()
})
it('supports 64 fields, 50 chart values, and per-field form styling', () => {
  const items = Array.from({ length: 64 }, (_, i) => ({
    name: 'field' + i,
    element: { blockType: 'sectionHeading', text: String(i) },
  }))
  const design = {
    title: 'Test',
    layout: { children: items.map(({ name }) => ({ field: name })) },
    fields: items,
  }
  expect(buildDesignedSection(design, schemas).children).toHaveLength(64)
  const build = (n: number) =>
    buildPageSection(
      {
        blockType: 'composableSection',
        children: [
          {
            blockType: 'sectionForm',
            form: 'f1',
            appearance: 'soft',
            fieldStyles: [{ keyName: 'name', span: 'half', surface: '#111111' }],
          },
          {
            blockType: 'sectionBarChart',
            bars: Array.from({ length: n }, (_, i) => ({ label: String(i), value: i })),
          },
        ],
      },
      schemas,
    )
  expect(build(50).children).toHaveLength(2)
  expect(() => build(51)).toThrow()
})
it('commits a batch once, keeps content when redesigning and rolls back failed edits', async () => {
  let state: EditorAgentState = {
    document: { collection: 'pages', layout: [] },
    revision: 0,
    schemas,
  }
  const commit = vi.fn(({ document, revision }) => {
    state = { ...state, document, revision }
  })
  const tools = createUnsteadyAgentTools({ getState: () => state, commit, resource: vi.fn() })
  for (const name of ['edit_form', 'find_forms', 'create_form', 'generate_image'])
    expect(tools.some((t) => t.name === 'live_editor_' + name)).toBe(true)
  const batch = tools.find((t) => t.name === 'live_editor_batch')!
  expect(designChatToolDefinitions.map((t) => t.name)).toContain(batch.name)
  const create = { type: 'design_section', section: { title: 'Cover', markup } }
  expect(
    (await batch.execute({ expectedRevision: 0, commands: [create, { type: 'invalid' }] })).isError,
  ).toBe(true)
  expect(commit).not.toHaveBeenCalled()
  await batch.execute({ expectedRevision: 0, commands: [create, { ...create }] })
  expect(commit).toHaveBeenCalledTimes(1)
  const first = state.document.layout![0]!
  const redesign = {
    type: 'redesign_section',
    blockId: first.id,
    layout: { children: [{ field: 'portrait', style: { width: '60%' } }] },
  }
  expect(await batch.execute({ expectedRevision: 1, commands: [redesign] })).toMatchObject({
    structuredContent: { revision: 2 },
  })
  expect(state.document.layout![0]!.children).toEqual(first.children)
  expect(
    (
      await batch.execute({
        expectedRevision: 2,
        commands: [{ ...redesign, layout: { children: [{ field: 'wrong' }] } }],
      })
    ).isError,
  ).toBe(true)
})
it('calculates only finite arithmetic on named inputs', () => {
  const vars = new Map([
    ['income', 4000],
    ['rate', 2.5],
  ])
  expect(calculate('(income - 1000) * rate / 100', vars)).toBe(75)
  for (const formula of ['1/0', 'eval(3)', 'constructor', 'income.x', '-', '2**2'])
    expect(calculate(formula, vars)).toBeNull()
})

it('authorizes a native selector, playlist, chart, and conditional form in the same design',()=>{
 const fields=[
  {name:'pick',element:{blockType:'sectionChoices',channel:'budget',limit:'320000000',items:[{label:'Child credit',keyName:'credit',group:'child',value:'22500000',image:'img_1'}]}},
  {name:'videos',element:{blockType:'sectionPlaylist',items:[{label:'Hearing',youtubeUrl:'https://youtu.be/123456789ab'}]}},
  {name:'chart',element:{blockType:'sectionComparison',items:[{label:'FY26',category:'A',value:'27'}]}},
  {name:'response',element:{blockType:'sectionForm',form:'form1',arrangement:'steps',fieldStyles:[{keyName:'first',span:'4',step:'Name'}]}},
 ]
 const build=(when:unknown)=>buildDesignedSection({title:'Test',fields,layout:{children:fields.map(({name})=>name==='response'?{field:name,when}:{field:name})}},schemas)
 expect(build({channel:'budget',test:'review'}).children).toHaveLength(4)
 expect(()=>build({channel:'budget',test:'arbitrary'})).toThrow()
 expect(()=>build({channel:'budget',test:'selected'})).toThrow()
 Object.assign(fields[1]!.element.items![0]!,{youtubeUrl:'javascript:alert(1)'})
 expect(()=>build({channel:'budget',test:'review'})).toThrow()
})
it('shares layout review with Design and rejects stale repairs',async()=>{
 const review=vi.fn(async()=>({fixes:[]}))
 const tools=createUnsteadyAgentTools({getState:()=>({document:{collection:'pages',layout:[]},revision:4,schemas}),commit:vi.fn(),review})
 const tool=tools.find(t=>t.name==='live_editor_review_layout')!
 expect(designChatToolDefinitions.map(t=>t.name)).toContain(tool.name)
 expect((await tool.execute({repair:true,expectedRevision:3})).isError).toBe(true)
 expect(review).not.toHaveBeenCalled()
 expect((await tool.execute({viewport:'mobile'})).structuredContent).toMatchObject({revision:4,repaired:false})
})

it('runs shared design shortcuts as revision-checked draft transactions', async () => {
 let state:EditorAgentState={document:{collection:'pages',layout:[]},revision:0,schemas}
 const tools=createUnsteadyAgentTools({getState:()=>state,commit:next=>{state={...state,...next}},review:vi.fn(async()=>({fixes:[]}))})
 async function invoke(name:string,args:object){
  const tool=tools.find(t=>t.name==='live_editor_'+name)!
  expect(designChatToolDefinitions.some(t=>t.name===tool.name)).toBe(true)
  const response=await tool.execute({expectedRevision:state.revision,...args})
  expect(response.isError,JSON.stringify(response.structuredContent)).toBeFalsy()
 }
 await invoke('create_comparison_chart',{title:'History',unit:'USD',items:[{label:'2020',category:'Revenue',value:235}]})
 const blockId=state.document.layout![0]!.id
 await invoke('configure_editable_fields',{blockId,controls:[{label:'Units',target:{block:'Figures',field:'unit'}}]})
 await invoke('redesign_section',{blockId,layout:{children:[{field:'Figures'}]}})
 await invoke('improve_typography',{blockId,fields:[{field:'Figures',role:'body'}]})
 const items=[{label:'Credit',keyName:'credit',value:'100'}]
 await invoke('batch',{commands:[{type:'design_section',section:{title:'Relief',fields:[{name:'Choices',element:{blockType:'sectionChoices',channel:'budget',items}}],layout:{children:[{field:'Choices'}]}}}]})
 const choices=()=> (state.document.layout![1]!.children as {id:string}[])[0]!
 await invoke('style_interactive_cards',{blockId:choices().id,cardAccent:'navy',cardShape:'square',cardDensity:'compact'})
 expect(choices()).toMatchObject({items,cardAccent:'navy',cardShape:'square',cardDensity:'compact'})
 await invoke('repair_responsive_layout',{viewport:'mobile'})
 expect(state.revision).toBe(5) // Replacing a layout with itself does not create an undo entry.
})
