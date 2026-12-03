'use client'

import { createContext, useContext } from 'react'
import { useStudioUiStore, type createStudioComposerDraft } from '@/stores/studioUi'

export const StudioComposerDraftContext = createContext<ReturnType<typeof createStudioComposerDraft> | null>(null)

export function useStudioComposerStore() {
  return useContext(StudioComposerDraftContext) ?? useStudioUiStore
}
