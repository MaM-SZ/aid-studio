export function StudioModelMenuState({
  loading, error, hasModels, hasMatches, retry
}: {
  loading: boolean
  error: string
  hasModels: boolean
  hasMatches: boolean
  retry?: () => void
}) {
  if (loading) return <p className="studio-model-menu__state" role="status">正在读取可用模型…</p>
  if (error) return <div className="studio-model-menu__state is-error" role="alert">
    <span>{error}</span>
    {retry ? <button type="button" onClick={retry}>重新读取</button> : null}
  </div>
  if (!hasModels) return <p className="studio-model-menu__state" role="status">当前类型暂无可用模型</p>
  if (!hasMatches) return <p className="studio-model-menu__state" role="status">没有匹配的模型</p>
  return null
}
