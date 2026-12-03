'use client'

import { useStudioModels } from './useStudioCatalog'

/** Assistant and node composers read the same authenticated model directory. */
export function useCanvasAssistantModels(kind: 'image' | 'video', enabled = true) {
  return useStudioModels(kind, { canvas: true, enabled })
}
