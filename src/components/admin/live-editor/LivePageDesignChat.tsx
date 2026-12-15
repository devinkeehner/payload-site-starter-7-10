'use client'

import { useEffect, useRef } from 'react'
import { ArrowUp, Check, Paperclip, Square, X } from 'lucide-react'
import { type DesignUsage, designModels, designModelLabels, MAX_CHAT_MESSAGE } from '@/lib/live-editor/designChatProtocol'
import { designChatFileAccept } from './designChatAttachments'
import type { usePageDesignChat } from './usePageDesignChat'
import { ChatMessageContent } from '../ChatMessageContent'
import styles from './live-editor-chat.module.css'

function TurnCost({ usage }: { usage: DesignUsage }) {
  const rows = [
    ['Model requests', usage.requests],
    ['Input tokens', usage.input],
    ['Cached input', usage.cached],
    ['30-minute writes', usage.written - usage.longWrites],
    ['12-hour writes', usage.longWrites],
    ['Output tokens', usage.output],
    ['Of which reasoning', usage.reasoning],
    ['Web searches', usage.searches],
  ] as const
  return <details className={styles.cost}>
    <summary>{usage.partial ? 'Partial estimate' : 'Estimated cost'} · ${usage.estimatedUsd.toFixed(usage.estimatedUsd < 0.1 ? 4 : 2)}</summary>
    <dl>{rows.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value.toLocaleString('en-US')}</dd></div>
    )}</dl>
    <small>USD at list rates for reported tokens and web searches. Excludes image generation and account discounts.</small>
  </details>
}

export function LivePageDesignChat({ chat }: { chat: ReturnType<typeof usePageDesignChat> }) {
  const picker = useRef<HTMLInputElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const working = Boolean(chat.activity)
  useEffect(() => {
    const element = transcript.current
    if (element) element.scrollTop = element.scrollHeight
  }, [chat.messages, chat.reply, chat.activity, chat.edits])

  return <section className={styles.panel} aria-label="Design chat">
    <header className={styles.header}>
      <div><h2>Design assistant</h2>
        <select className={styles.model} aria-label="Design model" value={chat.model}
          disabled={working || chat.busyElsewhere} onChange={event => chat.selectModel(event.target.value)}>
          {designModels.map(id => <option key={id} value={id}>{designModelLabels[id]} · High · Fast</option>)}
        </select>
      </div>
      <button type="button" onClick={chat.clear} disabled={!chat.available || !chat.messages.length}>New chat</button>
    </header>
    <div className={styles.playback}>
      <label><input type="checkbox" checked={chat.playback.following}
        onChange={event => chat.playback.setFollowing(event.target.checked)} /> Follow AI</label>
      {chat.playback.message && <>
        <span title={chat.playback.message}>{chat.playback.message}</span>
        <button type="button" onClick={chat.playback.player.skip} aria-label="Skip animation">Skip</button>
      </>}
    </div>
    <details className={styles.preferences}>
      <summary>Design preferences</summary>
      <form onSubmit={event => {
        event.preventDefault()
        void chat.savePreferences(String(new FormData(event.currentTarget).get('preferences') ?? ''))
      }}>
        <label>Style and project notes for this page
          <textarea key={chat.preferences} name="preferences" defaultValue={chat.preferences} maxLength={1200}
            disabled={!chat.available} rows={4} placeholder="Audience, brand colors, typography, sections to preserve…" />
        </label>
        <small>Private to your account. Kept across new chats and shared with the assistant.</small>
        <button disabled={!chat.available} type="submit">Save preferences</button>
      </form>
    </details>
    <div className={styles.transcript} ref={transcript} aria-label="Conversation">
      {!chat.messages.length && !chat.loading && !chat.error && <p className={styles.intro}>Describe a section, ask for a form, or have me pick a photo from your site gallery.</p>}
      {chat.messages.map(message => <article key={message.id} data-role={message.role}>
        <strong>{message.role === 'user' ? 'You' : message.model ? designModelLabels[message.model] : 'Design assistant'}</strong>
        {message.elapsedMs != null && <small className={styles.elapsed}> · {(message.elapsedMs / 1000).toFixed(1)}s</small>}
        {message.usage && <TurnCost usage={message.usage} />}
        {message.content && <ChatMessageContent content={message.content} plain={message.role === 'user'} webSources={message.webSources} />}
        {message.attachments?.length ? <small>{[...new Set(message.attachments.map(file => file.name))].join(' · ')}</small> : null}
      </article>)}
      {chat.reply && <article data-role="assistant"><strong>{designModelLabels[chat.model]}</strong><ChatMessageContent content={chat.reply} /></article>}
      {chat.edits.length > 0 && <ol className={styles.edits} aria-label="Draft changes" aria-live="polite">
        {chat.edits.map((edit, index) => <li key={index}><Check size={14} aria-hidden="true" />{edit}</li>)}
      </ol>}
      {chat.loading && <p className={styles.activity} role="status">Loading conversation…</p>}
      {chat.busyElsewhere && <p className={styles.activity} role="status">This conversation is waiting for another turn to finish…</p>}
      {chat.activity && <p className={styles.activity} role="status">{chat.activity}…</p>}
      {chat.error && <p className={styles.error} role="alert">{chat.error}{!chat.available && !chat.loading && !working && !chat.busyElsewhere &&
        <> <button type="button" onClick={chat.retry}>Reload conversation</button></>}</p>}
    </div>
    <form className={styles.composer} onSubmit={event => { event.preventDefault(); void chat.send() }}
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
      onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); chat.addFiles(Array.from(event.dataTransfer.files)) } }}>
      {chat.files.length > 0 && <ul className={styles.files} aria-label="Attachments">
        {chat.files.map(item => <li key={item.id}>
          <span title={item.file.name}>{item.file.name}</span>
          <button type="button" aria-label={`Remove ${item.file.name}`} onClick={() => chat.removeFile(item.id)} disabled={working}><X size={14} /></button>
          {item.uploaded ? <small>Added to the site library</small> : item.kind === 'video' ? <small>Will be added to the site library</small> : item.kind !== 'text' &&
            <label><input type="checkbox" checked={item.useInDraft} disabled={working}
              onChange={event => chat.useInDraft(item.id, event.target.checked)} /> Add to site media library</label>}
        </li>)}
      </ul>}
      <textarea rows={3} maxLength={MAX_CHAT_MESSAGE} aria-label="Message the design assistant"
        placeholder="Describe a section or an edit…" value={chat.draft} onChange={event => chat.setDraft(event.target.value)}
        onPaste={event => {
          const images = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'))
          if (images.length) { event.preventDefault(); chat.addFiles(images) }
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault(); void chat.send()
          }
        }} />
      <div className={styles.actions}>
        <input type="file" ref={picker} hidden multiple accept={designChatFileAccept} onChange={event => {
          chat.addFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''
        }} />
        <button type="button" disabled={working} onClick={() => picker.current?.click()} aria-label="Attach files" title="Attach files"><Paperclip size={17} /></button>
        {working ? <button type="button" onClick={chat.stop} aria-label="Stop response" title="Stop response"><Square size={15} /></button>
          : <button type="submit" className={styles.send} aria-label="Send message" title="Send message"
            disabled={!chat.available || (!chat.draft.trim() && !chat.files.length)}><ArrowUp size={17} /></button>}
      </div>
      <small className={styles.notice}>Draft content, gallery thumbnails and references may be sent to OpenAI. Created forms are saved in Forms. This chat keeps up to eight reference images.</small>
    </form>
  </section>
}
