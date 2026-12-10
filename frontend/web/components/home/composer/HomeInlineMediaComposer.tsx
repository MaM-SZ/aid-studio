'use client'

import dynamic from 'next/dynamic'
import { useLayoutEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { UserGenerationResponse } from '@/types/generation-api'
import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { HOME_COMPOSER_MODES } from './HomeComposerBox'
import type { HomeMediaKind } from '../generation/homeMediaGeneration'

const HomeMediaComposer = dynamic(() => import('../generation/HomeMediaComposer').then(mod => mod.HomeMediaComposer), {
  ssr: false,
  loading: HomeMediaLoading
})

function HomeMediaLoading() {
  const { t } = useUiLanguage()
  return <p className="home-inline-media-notice" role="status">{t('media.loadingComposer')}</p>
}

type Props = {
  kind: HomeMediaKind | null
  visited: readonly HomeMediaKind[]
  target: RefObject<HTMLDivElement | null> | null
  token: string
  onRequireLogin: (actionName: string) => void
  beginSubmission: () => boolean
  endSubmission: () => void
  onAccepted: (kind: HomeMediaKind, response: UserGenerationResponse) => void
}

export function HomeInlineMediaComposer({ kind, visited, target, token, onRequireLogin, beginSubmission, endSubmission, onAccepted }: Props) {
  const { t } = useUiLanguage()
  // 首页与浮动面板共用同一个编辑器 DOM，保留提示词、素材预览和正在进行的请求。
  // Portal 容器在客户端创建，首页服务端渲染时延后挂载此组件。
  const [host] = useState(() => document.createElement('div'))
  useLayoutEffect(() => {
    const slot = target?.current
    if (!slot) return
    slot.appendChild(host)
    return () => host.remove()
  }, [host, target])

  // 登录沿用游客草稿，退出或切换账号时清空含账户素材的编辑器。
  const [account, setAccount] = useState({ token, revision: 0 })
  if (account.token !== token) {
    setAccount({ token, revision: account.revision + (account.token ? 1 : 0) })
  }

  return createPortal(visited.map(mediaKind => (
    <div key={`${mediaKind}:${account.revision}`} hidden={mediaKind !== kind}>
      <HomeMediaComposer
        kind={mediaKind}
        token={token}
        onRequireLogin={() => onRequireLogin(t(HOME_COMPOSER_MODES[mediaKind].label))}
        beginSubmission={beginSubmission}
        endSubmission={endSubmission}
        onAccepted={(response, active) => { if (active) onAccepted(mediaKind, response) }}
      />
    </div>
  )), host)
}
