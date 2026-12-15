import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PayloadRequest } from 'payload'
import { readDesignChatRequest, readDesignToolResult, streamDesignChat } from './designChatService'
import type { DesignChatRequest, DesignToolResult } from './designChatProtocol'

const chatId = 'da6be39c-78f3-4ac5-aee7-4d6481c6e20f'
const base: DesignChatRequest = { chatId, message: { content: 'Build a gallery and form.', attachments: [] } }
const body = (value: unknown) => new Request('https://cms.example.test/design-chat', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
})

function providerStream(output: unknown[], text?: string, usage?: object) {
  const events = [
    ...(text ? [{ type: 'response.output_text.delta', delta: text, item_id: 'msg_2', output_index: 0 }] : []),
    { type: 'response.completed', response: { id: 'resp_test', status: 'completed', output, usage } },
  ]
  return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('design chat', () => {
  it('sends strict resource schemas, gallery pixels and the reusable form ID through the real SDK', async () => {
    const gallery = 'live_editor_browse_gallery'
    const createForm = 'live_editor_create_form'
    const tenant = 'site-1'
    const form = {
      title: 'Request an appointment', submitButtonLabel: 'Request appointment', confirmationMessage: 'Request received.',
      fields: [{ type: 'email', label: 'Email', required: true, width: null, options: null }],
    }
    const functionResponse = (id: string, name: string, args: unknown) => providerStream([{
      type: 'function_call', id: 'fc_' + id, status: 'completed', call_id: id, name, arguments: JSON.stringify(args),
    }])
    const done = 'The appointment form is ready.'
    const provider = vi.fn()
      .mockResolvedValueOnce(functionResponse('gallery', gallery, { mediaId: 'picture', query: null, page: null }))
      .mockResolvedValueOnce(functionResponse('form', createForm, form))
      .mockResolvedValueOnce(functionResponse('retry', createForm, form))
      .mockResolvedValueOnce(providerStream([{
        type: 'message', id: 'msg_2', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: done, annotations: [] }],
      }], done))
    const imageURL = 'https://media.cthousegop.com/office.svg'
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="30" height="20" fill="green"/></svg>'
    vi.stubGlobal('fetch', (url: URL | string, init: RequestInit) => String(url) === imageURL ? new Response(svg) : provider(url, init))
    const photo = { id: 'picture', filename: 'office.svg', url: imageURL, mimeType: 'image/svg+xml', tenant }
    let savedForm: unknown
    const create = vi.fn(async ({ data }) => (savedForm = { ...data, id: 'appointment' }))
    const req = {
      user: { id: 'editor', collection: 'users', roles: ['alphaTester'], tenants: [{ tenant }] }, context: {},
      payload: { create, find: vi.fn(async ({ collection }) => ({ docs: collection === 'media' ? [photo] : savedForm ? [savedForm] : [] })) },
    } as unknown as PayloadRequest
    const events = await new Response(streamDesignChat(base, 'server-secret', 'user-1', new AbortController().signal, {
      history: [], references: [], finish: vi.fn().mockResolvedValue({ id: chatId, messages: [], busy: false }),
    }, vi.fn(), { req, tenantId: tenant })).text()
    expect(events).toContain(done)
    expect(events).toContain('Created form · Request an appointment')
    expect(events).toContain('Reused form · Request an appointment')
    const requests = provider.mock.calls.map(([, init]) => JSON.parse(init.body))
    expect(requests[0].tools).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: gallery, strict: true, parameters: expect.objectContaining({
        additionalProperties: false, required: ['query', 'page', 'mediaId'],
      }) }),
      expect.objectContaining({ name: 'live_editor_find_forms', strict: true }),
      expect.objectContaining({ name: 'live_editor_edit_form', strict: true }),
      expect.objectContaining({ name: 'live_editor_generate_image', strict: true }),
      expect.objectContaining({ name: createForm, strict: true, parameters: expect.objectContaining({
        properties: expect.objectContaining({ fields: expect.objectContaining({ items: expect.objectContaining({
          additionalProperties: false, required: ['type', 'label', 'required', 'width', 'options'],
        }) }) }),
      }) }),
    ]))
    expect(requests[1].input).toContainEqual(expect.objectContaining({ call_id: 'gallery', output: expect.arrayContaining([
      { type: 'input_text', text: expect.stringContaining('"mediaId":"picture"') },
      { type: 'input_image', image_url: expect.stringMatching(/^data:image\/jpeg;base64,/), detail: 'high' },
    ]) }))
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      collection: 'forms', req, overrideAccess: false, data: expect.objectContaining({
        fields: [{ blockType: 'email', name: 'email', label: 'Email', width: 100, required: true }],
      }),
    }))
    for (const [index, id, created] of [[2, 'form', true], [3, 'retry', false]] as const) {
      const call = requests[index].input.find((item: { type: string; call_id?: string }) => item.type === 'function_call_output' && item.call_id === id)
      expect(JSON.parse(call.output)).toMatchObject({ formId: 'appointment', created })
    }
  })

  it.each([undefined, 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'] as const)('runs the SDK tool loop with screenshots using %s', async model => {
    const screenshot = 'data:image/jpeg;base64,YWJj'
    const call = { id: chatId, name: 'live_editor_capture_canvas', arguments: { viewport: 'mobile' } }
    const fetch = vi.fn()
      .mockResolvedValueOnce(providerStream([
        { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'opaque-state' },
        { type: 'function_call', id: 'fc_1', status: 'completed', call_id: 'call_1', name: call.name, arguments: JSON.stringify(call.arguments) },
      ]))
      .mockResolvedValueOnce(providerStream([{
        type: 'message', id: 'msg_2', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: 'The layout is ready.', annotations: [] }],
      }], 'The layout is ready.'))
    vi.stubGlobal('fetch', fetch)
    const thread = { id: chatId, messages: [], busy: false }
    const finish = vi.fn().mockResolvedValue(thread)
    let acceptToolResult!: (result: DesignToolResult) => void
    const browserResult = new Promise<DesignToolResult>(resolve => { acceptToolResult = resolve })
    const runTool = vi.fn(async (_name, _args, send) => {
      send(call)
      return browserResult
    })
    const request: DesignChatRequest = {
      ...base, model, selectedId: 'card-1', message: { ...base.message, content:'Rename the heading only', attachments: [
        { kind: 'image', name: 'reference.jpg', data: screenshot },
        { kind: 'pdf', name: 'reference.pdf', data: 'data:application/pdf;base64,YWJj' },
      ] },
    }
    const stream = streamDesignChat(request, 'server-secret', 'user-1', new AbortController().signal, {
      references: [],
      history: [{ id: 'earlier', role: 'assistant', content: 'There is one gallery on this page.' }], finish,
    }, runTool)
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    expect(JSON.parse(decoder.decode((await reader.read()).value))).toEqual({ type: 'tool', call })
    expect(runTool).toHaveBeenCalledWith(call.name, call.arguments, expect.any(Function), expect.any(AbortSignal))
    expect(fetch).toHaveBeenCalledTimes(1)
    acceptToolResult({ id: chatId, output: '{"revision":2}', screenshot })
    const remaining = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      remaining.push(JSON.parse(decoder.decode(value)))
    }
    expect(remaining).toEqual([
      { type: 'text', delta: 'The layout is ready.' }, { type: 'done', thread },
    ])
    expect(finish).toHaveBeenCalledWith('The layout is ready.')
    const [url, first] = fetch.mock.calls[0]!
    expect(String(url)).toMatch(/\/responses$/)
    expect(new Headers(first.headers).get('authorization')).toBe('Bearer server-secret')
    const input = JSON.parse(first.body)
    expect(JSON.parse(fetch.mock.calls[1]![1].body).model).toBe(model ?? 'gpt-6.3-astra')
    expect(input).toMatchObject({ model: model ?? 'gpt-6.3-astra', service_tier: 'priority', reasoning: { effort: 'high' }, store: false, stream: true, parallel_tool_calls: false })
    expect(input.input.at(-1).content[0].prompt_cache_breakpoint).toEqual({mode:'explicit'})
    expect(input.input.at(-1).content.slice(1).every((item:{prompt_cache_breakpoint?:unknown})=>!item.prompt_cache_breakpoint)).toBe(true)
    expect(input.tools.map((item: { name: string }) => item.name)).not.toContain('live_editor_discover_tools')
    expect(input.tools.map((item: { name: string }) => item.name)).not.toContain('live_editor_save_section')
    expect(input.input).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'assistant' }),
      expect.objectContaining({ role: 'user', content: expect.arrayContaining([
        { type: 'input_image', image_url: screenshot, detail: 'auto' },
        { type: 'input_file', filename: 'reference.pdf', file_data: 'data:application/pdf;base64,YWJj' },
      ]) }),
    ]))
    expect(JSON.parse(fetch.mock.calls[1]![1].body).input).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'reasoning', encrypted_content: 'opaque-state' }),
      expect.objectContaining({ type: 'function_call_output', call_id: 'call_1', output: [
        { type: 'input_text', text: '{"revision":2}' },
        { type: 'input_image', image_url: screenshot, detail: 'high' },
      ] }),
    ]))
  })

  it('retrieves an earlier image from private chat history without a browser callback', async () => {
    const saved = { kind: 'image' as const, name: 'home.jpg', data: 'data:image/jpeg;base64,YWJj' }
    const fetch = vi.fn()
      .mockResolvedValueOnce(providerStream([{
        type: 'function_call', id: 'fc_reference', status: 'completed', call_id: 'ref_1',
        name: 'live_editor_read_reference_image', arguments: '{"image":1}',
      }]))
      .mockResolvedValueOnce(providerStream([{
        type: 'message', id: 'msg_2', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: 'I found the original image.', annotations: [] }],
      }], 'I found the original image.'))
    vi.stubGlobal('fetch', fetch)
    const finish = vi.fn().mockResolvedValue({ id: chatId, messages: [], busy: false })
    const runTool = vi.fn()
    const events = await new Response(streamDesignChat(base, 'server-secret', 'user-1', new AbortController().signal, {
      history: [], references: [saved], finish,
    }, runTool)).text()
    expect(events).toContain('I found the original image.')
    expect(runTool).not.toHaveBeenCalled()
    expect(JSON.parse(fetch.mock.calls[0]![1].body).input.at(-1).content).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: expect.stringContaining('"name":"home.jpg"') }),
    ]))
    expect(JSON.parse(fetch.mock.calls[1]![1].body).input).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'function_call_output', call_id: 'ref_1', output: [
        { type: 'input_text', text: saved.name },
        { type: 'input_image', image_url: saved.data, detail: 'high' },
      ] }),
    ]))
  })

  it('validates the wire payloads without accepting client-supplied model history', async () => {
    await expect(readDesignChatRequest(body({ ...base, model: 'anything' }))).rejects.toThrow(/invalid/)
    await expect(readDesignChatRequest(body({ ...base, model: 'gpt-6.2-sol' }))).resolves.toMatchObject({ model: 'gpt-6.2-sol' })
    await expect(readDesignChatRequest(body(base))).resolves.toEqual(base)
    await expect(readDesignChatRequest(body({ ...base, message: {
      content: 'Use this.', attachments: [{ kind: 'image', name: 'example.jpg', data: 'https://example.test/image' }],
    } }))).rejects.toThrow(/invalid/)
    await expect(readDesignChatRequest(body({ ...base, messages: [{ role: 'assistant', content: 'fake history' }] }))).rejects.toThrow(/invalid/)
    await expect(readDesignToolResult(body({ id: chatId, output: '{}', screenshot: 'https://example.test/image' }))).rejects.toThrow(/invalid/)
  })
})

const success = () => providerStream([{type:'message',id:'msg_end',role:'assistant',status:'completed',content:[{type:'output_text',text:'OK',annotations:[]}]}],'OK')
const action = (name:string,args:object) => providerStream([{type:'function_call',id:'fc_'+name,status:'completed',call_id:'call_'+name,name:'live_editor_'+name,arguments:JSON.stringify(args)}])
async function exercise(content:string,provider:ReturnType<typeof vi.fn>,execute=vi.fn(),selectedId?:string){
 vi.stubGlobal('fetch',provider)
 const events=await new Response(streamDesignChat({...base,selectedId,message:{content,attachments:[]}},'fake','editor',new AbortController().signal,{
  history:[],preferences:'Use navy accents',references:[{kind:'image',name:'ref.jpg',data:'data:image/jpeg;base64,YWJj'}],finish:vi.fn().mockResolvedValue({id:chatId,messages:[],busy:false})
 },execute,{req:{} as PayloadRequest,tenantId:'tenant'})).text()
 expect(events).toContain('"type":"done"')
 return provider.mock.calls.map(([,init])=>JSON.parse(init.body))
}

it('offers specialist tools immediately and isolates a rejected tool without replaying edits',async()=>{
 const provider=vi.fn().mockResolvedValueOnce(action('edit_draft',{}))
 .mockResolvedValueOnce(new Response(JSON.stringify({error:{code:'invalid_function_parameters',message:"Invalid schema for function 'live_editor_import_image'",param:'tools[2].parameters'}}),{status:400,headers:{'Content-Type':'application/json'}}))
 .mockResolvedValueOnce(success())
 const execute=vi.fn().mockResolvedValue({id:chatId,output:'{"changed":true}'})
 const requests=await exercise('Rename a label',provider,execute)
 expect(execute).toHaveBeenCalledTimes(1)
 expect(requests).toHaveLength(3)
 expect(requests[0].tools).toEqual(requests[1].tools)
 expect(requests[0].input[0]).toEqual(requests[1].input[0])
 const names=requests.map(r=>r.tools.map((t:{name:string})=>t.name))
 expect(names[0]).toContain('live_editor_import_image')
 expect(names[2]).toEqual(names[0].filter((name:string)=>name!=='live_editor_import_image'))
 expect(names[2]).toContain('live_editor_browse_gallery')
 expect(JSON.stringify(requests[0].input)).toContain('Use navy accents')
})

it('only runs the visual checks requested by the model, even with a selection',async()=>{
 const preview={viewport:'mobile',heading:'Relief'}
 const provider=vi.fn().mockResolvedValueOnce(action('style_interactive_cards',{}))
   .mockResolvedValueOnce(action('capture_site_preview',preview)).mockResolvedValueOnce(success())
 const execute=vi.fn(async(name:string,_args:unknown)=>({id:chatId,output:name.endsWith('cards')?'{"changed":true,"heading":"Relief"}':'{}',screenshot:name.includes('capture')?'data:image/jpeg;base64,YWJj':undefined}))
 await exercise('Style the cards',provider,execute,'selected')
 expect(execute.mock.calls.map(call=>call[0])).toEqual(['live_editor_style_interactive_cards','live_editor_capture_site_preview'])
 expect(execute.mock.calls[1]?.[1]).toEqual(preview)
})

it('validates every serialized design tool before build',async()=>{
 const send=globalThis.fetch
 vi.stubEnv('DESIGN_REFERENCE_CAPTURE_URL','https://example.org/capture')
 vi.stubEnv('DESIGN_REFERENCE_CAPTURE_TOKEN','test')
 try{
 const [request]=await exercise('Rename a label',vi.fn().mockResolvedValueOnce(success()))
 const [visual]=await exercise('Build a gallery, form, chart, mobile layout, reference and search online',vi.fn().mockResolvedValueOnce(success()))
 expect(visual.tools).toEqual(request.tools)
 expect(visual.input[0]).toEqual(request.input[0])
 expect(visual.tool_choice).toBe('auto')
 expect(request.tool_choice).toBe('auto')
 const {designChatToolDefinitions}=await import('./designChatTools')
 const {designResourceDefinitions}=await import('./designResourceSchemas')
 const names=new Set<string>()
 function validate(s:any,strict:boolean){
  if(!s||typeof s!=='object')return
  if(strict && s.type==='object'){
   expect(s.additionalProperties).toBe(false)
   expect(new Set(s.required)).toEqual(new Set(Object.keys(s.properties)))
  }
  if(strict)expect(s.format).not.toBe('uri')
  for(const v of Object.values(s))validate(v,strict)
 }
 for(const t of request.tools){
  if(t.type!=='function')continue
  expect(names.has(t.name)).toBe(false)
  names.add(t.name)
  expect(t.parameters.type).toBe('object')
  validate(t.parameters,t.strict)
 }
 for(const t of [...designChatToolDefinitions,...designResourceDefinitions,{name:'capture_reference_page'}])expect(names.has(t.name),t.name).toBe(true)
 expect(request.prompt_cache_options).toEqual({mode:'implicit',ttl:'30m'})
 expect(request.prompt_cache_key).toMatch(/^design-assistant-v/)
 expect(request.input[0]).toMatchObject({role:'developer',content:[{type:'input_text',prompt_cache_breakpoint:{mode:'explicit',ttl:'12h'}}]})
 expect(request.input[0].content[0].text).toContain('sectionChoices')
 expect(request.input[0].content[0].text).not.toContain('Use navy accents')
 expect(request.tools.some((t:{type:string})=>t.type.startsWith('web_search'))).toBe(true)
 // Exercise both cache boundaries on a synthetic request. Keep the tool list and
 // shared manual identical across builds and vary only the short-lived user text.
 const checkInput = [request.input[0],{role:'user',content:[
   {...request.input.at(-1).content[0],text:'Do not call tools. Reply OK. Schema check '+(process.env.RENDER_GIT_COMMIT?.slice(0,8)??'local')},
   {type:'input_text',text:'There is no live draft for this test.'},
 ]}]
 expect(checkInput[1].content[0].prompt_cache_breakpoint).toEqual({mode:'explicit'})
 const required = process.env.DESIGN_SCHEMA_CHECK==='1'
 if(required || (process.env.RENDER && process.env.OPENAI_API_KEY && process.env.DESIGN_SCHEMA_CHECK==='build')){
  const key=process.env.OPENAI_API_KEY
  if(!key)throw new Error('Set OPENAI_API_KEY for the live tool check')
  const response=await send('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:request.model,tools:request.tools,tool_choice:request.tool_choice,prompt_cache_options:request.prompt_cache_options,prompt_cache_key:request.prompt_cache_key,input:checkInput,max_output_tokens:128,store:false,service_tier:'priority',reasoning:{effort:'high'}}),signal:AbortSignal.timeout(30000)}).catch(()=>{
    if(required)throw new Error('Design provider unreachable')
    console.warn('Live design tool check skipped: provider unreachable')
    return null
  })
  if(!response)return
  if (!required && (response.status===429 || response.status>=500)){
    console.warn('Live design tool check skipped',response.status)
    return
  }
  if(response.ok){
    const {usage}=await response.json()
    console.info('Live design tool check passed',JSON.stringify({input:usage?.input_tokens,cached:usage?.input_tokens_details?.cached_tokens,written:usage?.input_tokens_details?.cache_write_tokens}))
  }
  if(!response.ok){
   const error=(await response.json()).error
   throw new Error('Design tool check failed '+response.status+' '+error.code+' '+error.param)
  }
 }
 }finally{vi.unstubAllEnvs()}
},35000)

it('guides a blank page build toward a first visible section without changing tool availability', async () => {
  const provider = vi.fn().mockResolvedValueOnce(action('read_document', {})).mockResolvedValueOnce(success())
  const execute = vi.fn().mockResolvedValue({ id: chatId, output: '{"ok":true,"data":{"revision":0,"blocks":[]}}' })
  const [first, next] = await exercise('Make a whole page', provider, execute)
  expect(first.input[0].content[0].text).toContain('one section per tool call')
  expect(next.tools).toEqual(first.tools)
  const output = JSON.parse(next.input.find((item: { type: string }) => item.type === 'function_call_output').output)
  expect(output.pageBuildHint).toContain('write the hero now')
  expect(output.secondsRemaining).toBeGreaterThan(0)
  expect(output.data.revision).toBe(0)
})

it('saves a per-turn estimate for streamed tool and answer requests', async () => {
  const usage = { input_tokens: 2000, input_tokens_details: { cached_tokens: 1500, cache_write_tokens: 0 },
    output_tokens: 100, output_tokens_details: { reasoning_tokens: 40 }, total_tokens: 2100 }
  const provider = vi.fn()
    .mockResolvedValueOnce(providerStream([{ type: 'function_call', id: 'fc_test', call_id: 'c_test',
      name: 'live_editor_read_document', arguments: '{}', status: 'completed' }], undefined, usage))
    .mockResolvedValueOnce(providerStream([{ type: 'message', role: 'assistant', id: 'msg_2', status: 'completed',
      content: [{ type: 'output_text', text: 'Ready', annotations: [] }] }], 'Ready', usage))
  vi.stubGlobal('fetch', provider)
  const finish = vi.fn().mockResolvedValue({ id: chatId, messages: [], busy: false })
  await new Response(streamDesignChat({ ...base, model: 'gpt-6.1-terra' }, 'fake', 'editor',
    new AbortController().signal, { history: [], references: [], finish },
    vi.fn().mockResolvedValue({ id: chatId, output: '{"ok":true}' }))).text()
  expect(finish).toHaveBeenCalledWith('Ready', expect.objectContaining({ usage: expect.objectContaining({
    requests: 2, input: 4000, cached: 3000, output: 200, reasoning: 80, estimatedUsd: 0.0043,
  }) }))
  expect(JSON.parse(provider.mock.calls[1]![1].body).prompt_cache_options).toEqual({ mode: 'implicit', ttl: '30m' })
})
