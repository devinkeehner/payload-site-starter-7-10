export const MAX_DESIGN_STEPS = 48
export const MAX_CHAT_MESSAGES = 18
export const MAX_CHAT_ATTACHMENTS = 4
export const MAX_SAVED_REFERENCE_IMAGES = 8
export const MAX_CHAT_MESSAGE = 8_000
export const MAX_CHAT_IMAGE = 500_000
export const MAX_CHAT_PDF = 2_850_000
export const MAX_CHAT_BODY = 8_000_000
export const DESIGN_CHAT_RUN_MS = 240_000

export const designModels = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'] as const
export type DesignModel = typeof designModels[number]
export const designModelLabels: Record<DesignModel, string> = {
  'gpt-6.3-astra': 'Astra 6.3',
  'gpt-6.2-sol': 'Sol 6.2',
  'gpt-6.1-terra': 'Terra 6.1',
  'gpt-6-luna': 'Luna 6',
}

export type ChatAttachment =
  | { kind: 'image' | 'pdf' | 'text'; name: string; data: string }
  | { kind: 'media'; name: string; mediaId: string; mediaType: 'image' | 'video' | 'pdf' }

export type DesignReferenceImage = { kind: 'image'; name: string; data: string }

export type StoredChatAttachment = Exclude<ChatAttachment, { data: string }> |
  Pick<Extract<ChatAttachment, { data: string }>, 'kind' | 'name'>

export type DesignUsage = {
  requests: number
  input: number
  cached: number
  written: number
  longWrites: number
  output: number
  reasoning: number
  searches: number
  estimatedUsd: number
  partial?: boolean
}

export type StoredDesignChatMessage = {
  usage?: DesignUsage
  id: string
  role: 'user' | 'assistant'
  content: string
  attachments?: StoredChatAttachment[]
  webSources?: string[]
  model?: DesignModel
  elapsedMs?: number
}

export type DesignChatThread = { preferences?: string; id: string; messages: StoredDesignChatMessage[]; busy: boolean }
export type DesignChatRequest = {
  model?: DesignModel
  chatId: string
  message: { content: string; attachments: ChatAttachment[] }
  selectedId?: string
}

export type DesignToolCall = { id: string; name: string; arguments: unknown }
export type DesignToolResult = { id: string; output: string; screenshot?: string }
export type DesignChatEvent =
  | { type: 'text'; delta: string }
  | { type: 'activity'; text: string; completed?: string }
  | { type: 'tool'; call: DesignToolCall }
  | { type: 'done'; thread: DesignChatThread }
  | { type: 'error'; message: string }
