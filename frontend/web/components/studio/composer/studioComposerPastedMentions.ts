import { Extension } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { StudioComposerRef } from '@/types/studio'

type PastedMention = {
  id: string
  nodeId: string
  token: string
  from: number
  to: number
}

const pastedMentions = new PluginKey<PastedMention[]>('studioPastedMentions')
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const word = /[\p{L}\p{N}\p{M}_]/u

function findPastedMentions(text: string, refs: StudioComposerRef[]) {
  const byToken = new Map<string, string | null>()
  for (const { title, nodeId } of refs) {
    if (!nodeId || !title.trim() || /[\r\n]/.test(title)) continue
    const token = '@' + title
    byToken.set(token, byToken.has(token) ? null : nodeId)
  }
  const tokens = [...byToken.keys()].sort((a, b) => b.length - a.length)
  const matches: PastedMention[] = []
  for (let from = text.indexOf('@'); from !== -1; from = text.indexOf('@', from + 1)) {
    const previous = text[from - 1]
    if (previous && word.test(previous) && !cjk.test(previous)) continue
    const token = tokens.find(item => {
      if (!text.startsWith(item, from)) return false
      const after = String.fromCodePoint(text.codePointAt(from + item.length) ?? 0)
      return !word.test(after) || (cjk.test(item) && cjk.test(after))
    })
    if (!token) continue
    const nodeId = byToken.get(token)
    const to = from + token.length
    if (nodeId) matches.push({ id: String(from), nodeId, token, from, to })
    from = to - 1
  }
  return matches
}

export const StudioPastedMentions = Extension.create({
  name: 'studioPastedMentions',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: pastedMentions,
      state: {
        init: (): PastedMention[] => [],
        apply(transaction, previous) {
          const next = transaction.getMeta(pastedMentions) as PastedMention[] | undefined
          if (next) return next
          if (!transaction.docChanged) return previous
          return previous.flatMap(item => {
            const from = transaction.mapping.map(item.from, 1)
            const to = transaction.mapping.map(item.to, -1)
            return from < to && transaction.doc.textBetween(from, to, '\n', '\0') === item.token
              ? [{ ...item, from, to }] : []
          })
        }
      },
      props: {
        decorations(state) {
          const pending = pastedMentions.getState(state)
          if (!pending?.length) return null
          return DecorationSet.create(state.doc, pending.map(item => Decoration.inline(item.from, item.to, {
            class: 'studio-composer-pasted-mention',
            'data-studio-pasted-mention': item.id
          })))
        }
      }
    })]
  }
})

export function studioPastedMentionsAt(view: EditorView) {
  return pastedMentions.getState(view.state) ?? []
}

export function pasteStudioPromptText(view: EditorView, text: string, refs: StudioComposerRef[]) {
  const normalized = text.replace(/\r\n?/g, '\n')
  if (!normalized) return
  const { schema } = view.state
  const content = normalized.split('\n').flatMap((line, i) => [
    ...(i > 0 ? [schema.nodes.hardBreak.create()] : []),
    ...(line ? [schema.text(line)] : [])
  ])
  const transaction = view.state.tr.replaceSelection(new Slice(Fragment.fromArray(content), 0, 0))
  const origin = transaction.selection.from - normalized.length
  const matches = origin < 0 ? [] : findPastedMentions(normalized, refs).map(item => ({
    ...item, from: item.from + origin, to: item.to + origin
  })).filter(item => transaction.doc.textBetween(item.from, item.to, '\n', '\0') === item.token)
  view.dispatch(transaction.setMeta(pastedMentions, matches).setMeta('paste', true).scrollIntoView())
}

export function confirmStudioPastedMentions(
  view: EditorView,
  targetId: string,
  all: boolean,
  resolve: (nodeId: string, token: string) => StudioComposerRef | undefined
) {
  const pending = studioPastedMentionsAt(view)
  const transaction = view.state.tr.setMeta(pastedMentions, [])
  const inserted: StudioComposerRef[] = []
  for (const item of [...pending].reverse()) {
    if (!all && item.id !== targetId) continue
    const ref = resolve(item.nodeId, item.token)
    if (!ref) continue
    transaction.replaceWith(item.from, item.to, view.state.schema.nodes.studioMention.create({
      id: ref.id,
      label: ref.title,
      previewUrl: ref.previewUrl ?? null,
      mediaKind: ref.mediaKind,
      sourceKey: ref.sourceKey ?? null
    }))
    inserted.push(ref)
  }
  view.dispatch(transaction)
  return inserted.reverse()
}
