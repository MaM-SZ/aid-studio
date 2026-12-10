import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { AudioClientContract } from '@/types/audio-model'
import { StudioAudioParamsPopover } from './StudioAudioParamsPopover'

const textOnly: AudioClientContract = {
  schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  promptPath: 'text',
  resultKind: 'audio',
  managedFields: [],
  files: {},
  sharedChoices: {},
  minimumBillableSeconds: 0
}

function renderPopover(contract: AudioClientContract) {
  return renderToStaticMarkup(createElement(StudioAudioParamsPopover, {
    contract, value: {}, errors: {}, onChange: () => undefined, onUpload: async () => undefined
  }))
}

it('hides audio settings when the only input is the composer text', () => {
  expect(renderPopover(textOnly)).toBe('')
})

it('keeps audio settings when the capability has an editable field', () => {
  const contract = {
    ...textOnly,
    schema: { ...textOnly.schema, properties: { ...textOnly.schema.properties, speech_rate: { type: 'number' } } }
  }
  expect(renderPopover(contract)).toContain('aria-label="音频设置"')
})

it('keeps the popover when it provides a minimum billing duration', () => {
  expect(renderPopover({ ...textOnly, minimumBillableSeconds: 3 })).toContain('aria-label="音频设置"')
})
