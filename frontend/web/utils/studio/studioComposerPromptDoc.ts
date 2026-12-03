import type { StudioComposerRef, StudioMediaKind } from '@/types/studio'
import { readStudioCameraMarkAt, studioCameraMarkToken, type StudioCameraMark } from '@/utils/studio/studioCameraMark'

export type StudioPromptDocSpan =
  | { type: 'text'; text: string }
  | { type: 'mention'; ref: StudioComposerRef }
  | { type: 'camera'; mark: StudioCameraMark }

/** New chips have exact positions. Legacy references still match by title in document order. */
export function parseStudioPromptToSpans(
  prompt: string,
  refs: StudioComposerRef[]
): StudioPromptDocSpan[] {
  const queues = new Map<string, StudioComposerRef[]>()
  const positioned = new Map<number, StudioComposerRef>()
  for (const ref of refs) {
    if (Array.isArray(ref.promptMentionOffsets)) {
      for (const offset of ref.promptMentionOffsets) {
        if (Number.isInteger(offset) && offset >= 0 && prompt.startsWith(`@${ref.title}`, offset)) {
          positioned.set(offset, ref)
        }
      }
      continue
    }
    const title = ref.title
    const list = queues.get(title) ?? []
    list.push(ref)
    queues.set(title, list)
  }
  const titles = [...queues.keys()].sort((a, b) => b.length - a.length)
  const spans: StudioPromptDocSpan[] = []
  let i = 0
  let textBuf = ''

  const flushText = () => {
    if (!textBuf) return
    spans.push({ type: 'text', text: textBuf })
    textBuf = ''
  }

  while (i < prompt.length) {
    const camera = readStudioCameraMarkAt(prompt, i)
    if (camera && 'mark' in camera) {
      flushText()
      spans.push({ type: 'camera', mark: camera.mark })
      i += camera.length
      continue
    }
    if (camera && 'raw' in camera) {
      textBuf += camera.raw
      i += camera.raw.length
      continue
    }
    if (prompt[i] === '@') {
      const exact = positioned.get(i)
      if (exact) {
        flushText()
        spans.push({ type: 'mention', ref: exact })
        i += exact.title.length + 1
        continue
      }
      let matched = false
      for (const title of titles) {
        const token = `@${title}`
        if (!prompt.startsWith(token, i)) continue
        const queue = queues.get(title)
        flushText()
        if (queue && queue.length > 0) {
          spans.push({ type: 'mention', ref: queue.shift()! })
        } else {
          textBuf += token
          flushText()
        }
        i += token.length
        matched = true
        break
      }
      if (matched) continue
    }
    textBuf += prompt[i]
    i += 1
  }
  flushText()
  return spans
}

export function serializeStudioPromptSpans(spans: StudioPromptDocSpan[]): string {
  return spans.map((span) => {
    if (span.type === 'text') return span.text
    if (span.type === 'camera') return studioCameraMarkToken(span.mark)
    return `@${span.ref.title}`
  }).join('')
}

export function studioPromptMentionOffsets(spans: StudioPromptDocSpan[]): Map<string, number[]> {
  const result = new Map<string, number[]>()
  let offset = 0
  for (const span of spans) {
    if (span.type === 'mention') {
      const positions = result.get(span.ref.id) ?? []
      positions.push(offset)
      result.set(span.ref.id, positions)
    }
    offset += serializeStudioPromptSpans([span]).length
  }
  return result
}

export function withStudioPromptMentionOffsets(
  refs: StudioComposerRef[] | undefined,
  prompt: string,
  offsets: ReadonlyMap<string, number[]>
): StudioComposerRef[] | undefined {
  let changed = false
  const updated = refs?.flatMap(ref => {
    const positions = offsets.get(ref.id)
    if (!positions && ref.channel === 'mention' && ref.promptMentionOffsets?.length) {
      changed = true
      return []
    }
    if (!positions && !ref.promptMentionOffsets && !prompt.includes(`@${ref.title}`)) return ref
    const next = positions ?? []
    if (ref.promptMentionOffsets?.length === next.length && next.every((value, i) => value === ref.promptMentionOffsets?.[i])) return ref
    changed = true
    return { ...ref, promptMentionOffsets: next }
  })
  return changed ? updated : refs
}

type TiptapTextNode = { type: 'text'; text: string }
type TiptapMentionNode = {
  type: 'studioMention'
  attrs: {
    id: string
    label: string
    previewUrl: string | null
    mediaKind: StudioMediaKind
    sourceKey: string | null
  }
}
type TiptapCameraNode = {
  type: 'studioCameraMark'
  attrs: StudioCameraMark
}
type TiptapInline = TiptapTextNode | TiptapMentionNode | TiptapCameraNode | { type: 'hardBreak' }
type TiptapDoc = {
  type: 'doc'
  content: Array<{ type: 'paragraph'; content?: TiptapInline[] }>
}

/** spans → Tiptap JSON（多段按 \\n 拆 paragraph） */
export function studioPromptSpansToTiptapDoc(spans: StudioPromptDocSpan[]): TiptapDoc {
  const paragraphs: TiptapDoc['content'] = []
  let current: TiptapInline[] = []

  const pushParagraph = () => {
    paragraphs.push(current.length ? { type: 'paragraph', content: current } : { type: 'paragraph' })
    current = []
  }

  for (const span of spans) {
    if (span.type === 'camera') {
      current.push({ type: 'studioCameraMark', attrs: span.mark })
      continue
    }
    if (span.type === 'mention') {
      current.push({
        type: 'studioMention',
        attrs: {
          id: span.ref.id,
          label: span.ref.title,
          previewUrl: span.ref.previewUrl ?? null,
          mediaKind: span.ref.mediaKind,
          sourceKey: span.ref.sourceKey ?? null
        }
      })
      continue
    }
    const chunks = span.text.split('\n')
    chunks.forEach((chunk, index) => {
      if (chunk) current.push({ type: 'text', text: chunk })
      if (index < chunks.length - 1) pushParagraph()
    })
  }
  pushParagraph()
  return { type: 'doc', content: paragraphs }
}

export function tiptapDocToStudioPromptSpans(
  doc: TiptapDoc | object,
  refsById: Map<string, StudioComposerRef>
): StudioPromptDocSpan[] {
  const root = doc as TiptapDoc
  const spans: StudioPromptDocSpan[] = []
  const paragraphs = root.content ?? []
  paragraphs.forEach((paragraph, pIndex) => {
    if (pIndex > 0) {
      const last = spans[spans.length - 1]
      if (last?.type === 'text') last.text += '\n'
      else spans.push({ type: 'text', text: '\n' })
    }
    for (const node of paragraph.content ?? []) {
      if (node.type === 'text' || node.type === 'hardBreak') {
        const text = node.type === 'hardBreak' ? '\n' : node.text
        const last = spans[spans.length - 1]
        if (last?.type === 'text') last.text += text
        else spans.push({ type: 'text', text })
        continue
      }
      if (node.type === 'studioCameraMark') {
        spans.push({ type: 'camera', mark: node.attrs })
        continue
      }
      if (node.type === 'studioMention') {
        const fromMap = refsById.get(node.attrs.id)
        const ref: StudioComposerRef = fromMap ?? {
          id: node.attrs.id,
          kind: 'node',
          title: node.attrs.label,
          mediaKind: node.attrs.mediaKind,
          previewUrl: node.attrs.previewUrl ?? undefined,
          sourceKey: node.attrs.sourceKey ?? undefined
        }
        spans.push({ type: 'mention', ref })
      }
    }
  })
  return spans
}
