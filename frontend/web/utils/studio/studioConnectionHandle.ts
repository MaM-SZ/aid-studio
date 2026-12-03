export const STUDIO_CONNECTION_RADIUS_PX = 28
export const STUDIO_CONNECTION_HANDLE_SIZE_PX = 22
/** 外侧命中区：用于跟随吸附，不改变连线锚点默认位置 */
export const STUDIO_CONNECTION_HANDLE_ZONE_PX = 48
/** 图标跟随行程，允许在侧缘附近更自然地跟随指针 */
export const STUDIO_CONNECTION_HANDLE_TRAVEL_PX = 12
/** The resting visual center is this many screen pixels outside the card. */
export const STUDIO_CONNECTION_HANDLE_OUTSET_PX = 10

export type StudioConnectionSide = 'left' | 'right'

export interface StudioConnectionHandleHit {
  side: StudioConnectionSide
  x: number
  y: number
}

/** Pointer bounds and travel are both expressed in screen pixels. */
export function resolveStudioConnectionHandle(input: {
  pointerX: number
  pointerY: number
  rect: { left: number; top: number; right: number; bottom: number; height: number }
}): StudioConnectionHandleHit | null {
  const { pointerX, pointerY, rect } = input
  const centerY = rect.top + rect.height / 2
  const zone = STUDIO_CONNECTION_HANDLE_ZONE_PX
  const halfZone = zone / 2

  const inLeftZone =
    pointerX >= rect.left - zone &&
    pointerX <= rect.left &&
    pointerY >= centerY - halfZone &&
    pointerY <= centerY + halfZone

  const inRightZone =
    pointerX >= rect.right &&
    pointerX <= rect.right + zone &&
    pointerY >= centerY - halfZone &&
    pointerY <= centerY + halfZone

  const side = inLeftZone ? 'left' : inRightZone ? 'right' : null
  if (!side) return null

  // 跟随中心取卡片外缘中点外侧，图标默认就停在卡外，而不是压在描边上
  const centerX = side === 'left'
    ? rect.left - STUDIO_CONNECTION_HANDLE_OUTSET_PX
    : rect.right + STUDIO_CONNECTION_HANDLE_OUTSET_PX
  const clampTravel = (value: number) => Math.max(
    -STUDIO_CONNECTION_HANDLE_TRAVEL_PX,
    Math.min(STUDIO_CONNECTION_HANDLE_TRAVEL_PX, value)
  )

  return {
    side,
    x: clampTravel(pointerX - centerX),
    y: clampTravel(pointerY - centerY)
  }
}

export function studioConnectionPreviewPath(
  start: { x: number; y: number },
  end: { x: number; y: number },
  side: 'source' | 'target' = 'source'
): string {
  const bend = Math.max(56, Math.abs(end.x - start.x) * 0.45)
  const direction = side === 'source' ? 1 : -1
  return `M ${start.x} ${start.y} C ${start.x + bend * direction} ${start.y}, ${end.x - bend * direction} ${end.y}, ${end.x} ${end.y}`
}
