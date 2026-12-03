'use client'

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { AgentInfoVO, UserModelListItem } from '@/types/business-api'
import type { StudioMediaKind } from '@/types/studio'
import type { UserSkillDefinition } from '@/types/user-skill'
import { aidAgentList, canvasUserModelList, canvasUserModelListByFuncCodes, userModelList } from '@/utils/business/model'
import { userSkillRuntimeCatalog } from '@/utils/business/skill'
import { canvasQuoteIdentity } from '@/utils/canvas/canvasQuote'
import { useCanvasGatewayIdentity } from './useCanvasGatewayIdentity'

type CatalogState<T> = { data: T[]; loading: boolean; error: string; defaultModelCode?: string }

const modelCache = new Map<string, UserModelListItem[]>()
const funcDefaults = new Map<string, string | undefined>()
const modelInflight = new Map<string, Promise<UserModelListItem[]>>()
const modelDirectories = new Map<string, CatalogState<UserModelListItem>>()
const modelDirectoryListeners = new Set<() => void>()
const idleDirectory: CatalogState<UserModelListItem> = { data: [], loading: false, error: '' }
const pendingDirectory: CatalogState<UserModelListItem> = { ...idleDirectory, loading: true }
let modelSessionToken: string | null | undefined
let modelCanvasIdentity: string | undefined
let modelSessionGeneration = 0
let skillCache: UserSkillDefinition[] | null = null
let skillInflight: Promise<UserSkillDefinition[]> | null = null
let agentCache: AgentInfoVO[] | null = null
let agentInflight: Promise<AgentInfoVO[]> | null = null

function modelCatalogKey(mediaKind: StudioMediaKind, generateMode?: string, canvas = false): string {
  const token = typeof window === 'undefined' ? null : window.localStorage.getItem('token')
  const canvasIdentity = canvas ? canvasQuoteIdentity() : undefined
  if (token !== modelSessionToken || canvas && canvasIdentity !== modelCanvasIdentity) {
    modelSessionToken = token
    if (canvas) modelCanvasIdentity = canvasIdentity
    modelSessionGeneration += 1
    modelCache.clear()
    funcDefaults.clear()
    modelInflight.clear()
    modelDirectories.clear()
  }
  return `${modelSessionGeneration}:${canvas ? canvasIdentity : 'main'}:${mediaKind}:${generateMode ?? ''}`
}

function publishModelDirectory(key: string, state: CatalogState<UserModelListItem>) {
  modelDirectories.set(key, state)
  modelDirectoryListeners.forEach(listener => listener())
}

function subscribeModelDirectory(listener: () => void) {
  modelDirectoryListeners.add(listener)
  return () => { modelDirectoryListeners.delete(listener) }
}

function requestModelDirectory(mediaKind: StudioMediaKind, generateMode?: string, canvas = false, force = false) {
  const key = modelCatalogKey(mediaKind, generateMode, canvas)
  if (modelInflight.has(key) || (!force && modelDirectories.has(key))) return
  const previous = modelDirectories.get(key)
  const body = { modelType: mediaKind, ...(generateMode ? { generateMode } : {}) }
  const request = Promise.resolve().then(() => {
    if (process.env.NODE_ENV === 'test') return []
    return canvas ? canvasUserModelList(body, force) : userModelList(body)
  }).then((items) => {
      if (key === modelCatalogKey(mediaKind, generateMode, canvas)) {
        publishModelDirectory(key, { data: items, loading: false, error: '' })
      }
      return items
    }, () => {
      if (key === modelCatalogKey(mediaKind, generateMode, canvas)) {
        publishModelDirectory(key, { data: previous?.data ?? [], loading: false, error: '模型目录读取失败' })
      }
      return []
    })
    .finally(() => { if (modelInflight.get(key) === request) modelInflight.delete(key) })
  modelInflight.set(key, request)
  publishModelDirectory(key, { data: previous?.data ?? [], loading: true, error: '' })
}

function canvasFuncCatalogKey(funcCode: string, projectId: string): string {
  return modelCatalogKey('image', `func:${projectId}:${funcCode}`, true)
}

function loadCanvasModelsByFunc(funcCode: string, projectId: string): Promise<UserModelListItem[]> {
  const normalizedFuncCode = String(funcCode || '').trim()
  const normalizedProjectId = String(projectId || '').trim()
  if (!normalizedFuncCode || !normalizedProjectId) return Promise.resolve([])
  const key = canvasFuncCatalogKey(normalizedFuncCode, normalizedProjectId)
  const cached = modelCache.get(key)
  if (cached) return Promise.resolve(cached)
  const running = modelInflight.get(key)
  if (running) return running
  const request = canvasUserModelListByFuncCodes([normalizedFuncCode], normalizedProjectId)
    .then((groups) => {
      const group = groups.find((item) => item.funcCode === normalizedFuncCode)
      const items = [...(group?.models ?? [])]
      const defaultIndex = items.findIndex((item) => item.modelCode === group?.defaultModelCode)
      if (defaultIndex > 0) items.unshift(...items.splice(defaultIndex, 1))
      if (key === canvasFuncCatalogKey(normalizedFuncCode, normalizedProjectId)) {
        funcDefaults.set(key, group?.defaultModelCode ?? undefined)
        modelCache.set(key, items)
      }
      return items
    })
    .finally(() => { if (modelInflight.get(key) === request) modelInflight.delete(key) })
  modelInflight.set(key, request)
  return request
}

function loadSkills(): Promise<UserSkillDefinition[]> {
  if (process.env.NODE_ENV === 'test') return Promise.resolve([])
  if (skillCache) return Promise.resolve(skillCache)
  if (skillInflight) return skillInflight
  skillInflight = userSkillRuntimeCatalog()
    .then((items) => {
      skillCache = items
      return items
    })
    .finally(() => { skillInflight = null })
  return skillInflight
}

function loadAgents(): Promise<AgentInfoVO[]> {
  if (process.env.NODE_ENV === 'test') return Promise.resolve([])
  if (agentCache) return Promise.resolve(agentCache)
  if (agentInflight) return agentInflight
  agentInflight = aidAgentList()
    .then((groups) => {
      agentCache = groups.flatMap((group) => group.agents ?? [])
        .filter((agent) => agent.agentCode && agent.name)
      return agentCache
    })
    .finally(() => { agentInflight = null })
  return agentInflight
}

function useCatalog<T>(
  loader: () => Promise<T[]>,
  initial: T[] = [],
  enabled = true,
  key?: string
): CatalogState<T> {
  const [state, setState] = useState<CatalogState<T> & { key?: string }>({
    key, data: initial,
    loading: enabled,
    error: ''
  })
  useEffect(() => {
    if (!enabled) return
    let active = true
    Promise.resolve().then(() => {
      if (active) setState((current) => ({ ...(current.key === key ? current : { data: [] }), key, loading: true, error: '' }))
      return loader()
    }).then((data) => {
      if (active) setState({ key, data, loading: false, error: '' })
    }).catch(() => {
      if (active) setState({ key, data: [], loading: false, error: '数据加载失败' })
    })
    return () => { active = false }
  }, [enabled, loader, key])
  return state.key === key ? state : { data: initial, loading: enabled, error: '' }
}

function useModelDirectory(mediaKind: StudioMediaKind, generateMode: string | undefined, canvas: boolean, enabled: boolean) {
  const key = enabled ? modelCatalogKey(mediaKind, generateMode, canvas) : ''
  const read = () => key ? modelDirectories.get(key) ?? pendingDirectory : idleDirectory
  const state = useSyncExternalStore(subscribeModelDirectory, read, () => idleDirectory)
  useEffect(() => {
    if (key) requestModelDirectory(mediaKind, generateMode, canvas)
  }, [key, mediaKind, generateMode, canvas])
  const reload = useCallback(() => {
    if (key) requestModelDirectory(mediaKind, generateMode, canvas, true)
  }, [key, mediaKind, generateMode, canvas])
  return { state, reload }
}

export function useStudioModels(
  mediaKind: StudioMediaKind = 'image',
  options?: { enabled?: boolean; generateMode?: string; canvas?: boolean }
) {
  const generateMode = options?.generateMode
  const canvas = options?.canvas ?? false
  const { connected } = useCanvasGatewayIdentity()
  const enabled = options?.enabled !== false && (!canvas || connected)
  const includesBothImagePools = canvas && mediaKind === 'image' && !generateMode
  const first = useModelDirectory(mediaKind, includesBothImagePools ? 'text_to_image' : generateMode, canvas, enabled)
  const second = useModelDirectory('image', 'image_to_image', canvas, enabled && includesBothImagePools)
  const data = useMemo(() => {
    if (!includesBothImagePools || !second.state.data.length) return first.state.data
    const codes = new Set(first.state.data.map(model => model.modelCode))
    return [...first.state.data, ...second.state.data.filter(model => !codes.has(model.modelCode))]
  }, [first.state.data, includesBothImagePools, second.state.data])
  const reload = useCallback(() => {
    first.reload()
    second.reload()
  }, [first.reload, second.reload])
  return {
    data,
    loading: canvas && options?.enabled !== false && !connected || first.state.loading || second.state.loading,
    error: first.state.error || second.state.error,
    defaultModelCode: canvas && enabled ? data[0]?.modelCode : undefined,
    reload
  }
}

/** Warm the same image/video pools used by the node and assistant menus. */
export function useStudioCanvasModelPreload(enabled: boolean) {
  const { connected, identity } = useCanvasGatewayIdentity()
  useEffect(() => {
    if (!enabled || !connected) return
    requestModelDirectory('image', 'text_to_image', true)
    requestModelDirectory('image', 'image_to_image', true)
    requestModelDirectory('video', undefined, true)
  }, [enabled, connected, identity])
}

/** Canvas business model pool from POST /api/user/model/listByFunc. */
export function useStudioCanvasModelsByFunc(
  funcCode: string,
  projectId: string,
  enabled = true
): CatalogState<UserModelListItem> {
  const { connected } = useCanvasGatewayIdentity()
  const normalizedFuncCode = String(funcCode || '').trim()
  const normalizedProjectId = String(projectId || '').trim()
  const key = canvasFuncCatalogKey(normalizedFuncCode, normalizedProjectId)
  const requestEnabled = enabled && connected && Boolean(normalizedFuncCode && normalizedProjectId)
  const initial = modelCache.get(key) ?? []
  const stateKey = `${key}:${requestEnabled}`
  const [state, setState] = useState<CatalogState<UserModelListItem> & { key: string }>({
    key: stateKey,
    data: initial,
    loading: requestEnabled,
    error: ''
  })

  useEffect(() => {
    if (!requestEnabled) return
    let active = true
    void Promise.resolve().then(() => {
      if (active) setState({ key: stateKey, data: modelCache.get(key) ?? [], loading: true, error: '' })
      return loadCanvasModelsByFunc(normalizedFuncCode, normalizedProjectId)
    }).then((data) => {
      if (active) setState({ key: stateKey, data, loading: false, error: '' })
    }).catch(() => {
      if (active) setState({ key: stateKey, data: [], loading: false, error: '数据加载失败' })
    })
    return () => { active = false }
  }, [key, normalizedFuncCode, normalizedProjectId, requestEnabled, stateKey])

  if (!requestEnabled) return { data: [], loading: enabled && (!connected || !normalizedProjectId), error: '' }
  return { ...(state.key === stateKey ? state : { data: initial, loading: true, error: '' }), defaultModelCode: funcDefaults.get(key) }
}

export function useStudioSkills(): CatalogState<UserSkillDefinition> {
  return useCatalog(loadSkills, skillCache ?? [])
}

export function useStudioAgents(): CatalogState<AgentInfoVO> {
  return useCatalog(loadAgents, agentCache ?? [])
}
