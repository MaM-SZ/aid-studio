import { displayProviderName, providerCategoryLabel } from './providerCategory';
import React from 'react';
import ModelMigrationModal from './ModelMigrationModal';
import ModelMigrationHistory from './ModelMigrationHistory';
import { Alert, Avatar, Button, Input, Pagination, Select, Space, Switch, Table, Tag, Tooltip, message } from 'antd';
import { DeleteOutlined, DisconnectOutlined, EditOutlined, GlobalOutlined, LinkOutlined, PlusOutlined, ExperimentOutlined, SearchOutlined } from '@ant-design/icons';
import type { ManagementModelQuery, ManagementPoolListing } from '@/api/aid/aimanage';
import type { Model, Provider } from './types';
import { MODEL_TYPE_OPTIONS, GENERATE_MODE_OPTIONS, INPUT_REQUIREMENT_OPTIONS, getLabelByValue, getAntdTagColor } from '@/utils/enums';
import { useModelGenerationTest } from './useModelGenerationTest';
import { useAuth } from '@/hooks/useAuth';
import { ModelBillingOverview } from './BillingOverview';
import ModelInputOverview from './ModelInputOverview';
import { resolveProviderLogo } from '@/utils/builtinImages';

interface Props {
  provider: Provider | null;
  list: Model[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  query: ManagementModelQuery;
  onQueryChange: (query: ManagementModelQuery) => void;
  onKeywordChange: (keyword: string) => void;
  onAdd: () => void;
  onEdit: (row: Model) => void;
  onDelete: (row: Model) => void;
  /** 行内开关：直接启用或停用模型，无需进入编辑弹窗 */
  onToggleStatus: (row: Model, enabled: boolean) => Promise<void>;
  /** 打开真实模型总览抽屉 */
  onOpenOverview?: () => void;
  poolListing?: ManagementPoolListing;
  poolFailed: boolean;
  onOpenPoolOptions: () => void;
  onRetryPool: () => void;
  poolBindingLoading: boolean;
  onMigrationComplete: () => void;
  selectedModelIds: number[];
  onSelectionChange: (ids: number[]) => void;
  onOpenPoolBinding: (mode: 'bind' | 'unbind') => void;
}

export default function ModelTable({ provider, list, loading, failed, onRetry, page, total, pageSize, onPageChange,
  query, onQueryChange, onKeywordChange, onAdd, onEdit, onDelete, onToggleStatus, onOpenOverview,
  poolListing, poolFailed, onOpenPoolOptions, onRetryPool, poolBindingLoading, selectedModelIds,
  onSelectionChange, onOpenPoolBinding, onMigrationComplete }: Props) {
  const [migrationOpen, setMigrationOpen] = React.useState(false);
  const [migrationHistoryOpen, setMigrationHistoryOpen] = React.useState(false);
  const { handleTestModel, testingId, dialogs } = useModelGenerationTest();
  const [togglingId, setTogglingId] = React.useState<number | null>(null);
  const [scrollContainer, setScrollContainer] = React.useState<HTMLDivElement | null>(null);
  const toggling = React.useRef(false);
  const { hasPermi } = useAuth();
  const canEditPools = hasPermi('aid:funcconfig:edit');
  const poolActionDisabledReason = loading ? '模型列表加载中，请稍候' : undefined;
  const poolMap = React.useMemo(() => new Map(poolListing?.pools.map(pool => [String(pool.id), pool]) ?? []), [poolListing]);

  const handleToggleStatus = async (row: Model, enabled: boolean) => {
    if (toggling.current || row.id == null) return;
    toggling.current = true;
    setTogglingId(row.id);
    try {
      await onToggleStatus(row, enabled);
    } catch {
      // 请求失败由统一拦截器提示，列表保留原状态
    } finally {
      toggling.current = false;
      setTogglingId(null);
    }
  };

  if (!provider) {
    return <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8' }}>请选择左侧的服务商查看模型配置</div>;
  }

  const columns: any[] = [
    {
      title: '模型名称', dataIndex: 'modelName', width: 210,
      render: (name: string, row: Model) => <div className="model-table__model">
        <Avatar shape="square" size={34} src={row.logoUrl || resolveProviderLogo(provider.providerCode, provider.logoUrl)}>{(name || 'M').slice(0, 1)}</Avatar>
        <div className="model-table__model-label">
          <Tooltip title={name}><span>{name || '未命名模型'}</span></Tooltip>
          {row.relayed && <span className="model-table__relay-badge">通过 Relay 调用</span>}
        </div>
      </div>
    },
    {
      title: '计费配置', key: 'billingOverview', width: 330,
      render: (_: any, row: Model) => <ModelBillingOverview model={row} />
    },
    { title: '模型代码', dataIndex: 'modelCode', width: 155, ellipsis: true },
    { title: '真实模型名', dataIndex: 'realModelCode', width: 150, ellipsis: true, render: (v: string) => v || '--' },
    { title: '分类', dataIndex: 'modelType', width: 80, render: (v: string) => <Tag color={getAntdTagColor(MODEL_TYPE_OPTIONS, v)}>{getLabelByValue(MODEL_TYPE_OPTIONS, v)}</Tag> },
    { title: '模型能力', dataIndex: 'capabilities', width: 180, render: (_: unknown, row: Model) => row.capabilities?.length ? <Space size={[0, 4]} wrap>{row.capabilities.map((capability) => <Tag key={capability.code} color={capability.enabled ? 'blue' : undefined}>{capability.label}</Tag>)}</Space> : row.generateMode ? <Tag>{getLabelByValue(GENERATE_MODE_OPTIONS, row.generateMode)}</Tag> : '--' },
    { title: '输入要求', dataIndex: 'inputRequirement', width: 165, render: (_: unknown, row: Model) => <ModelInputOverview model={row} /> },
    {
      title: '模型池', key: 'pools', width: 190, render: (_: any, r: Model) => {
        if (!poolListing) return poolFailed ? <Button type="link" size="small" onClick={onRetryPool}>重试</Button>
          : <span style={{ color: '#94a3b8' }}>加载中</span>;
        const pools = (poolListing.modelPools[String(r.id)] || []).map((id) => poolMap.get(String(id))).filter(Boolean);
        if (pools.length === 0) return <Tag color="default">未绑定</Tag>;
        const visible = pools.slice(0, 2);
        return <Space size={4} wrap>
          {visible.map((pool) => <Tag key={pool!.id} color={pool!.status === '0' ? 'blue' : 'default'}>{pool!.funcName}</Tag>)}
          {pools.length > visible.length && <Tooltip title={pools.slice(2).map((pool) => pool!.funcName).join('、')}><Tag>+{pools.length - visible.length}</Tag></Tooltip>}
        </Space>;
      }
    },
    {
      title: '操作',
      key: 'ops',
      width: 250,
      fixed: 'right',
      render: (_: any, r: Model) => {
        const enabled = r.status === '0';
        return (
          <Space size={0}>
            {hasPermi('aid:aidmodel:edit') && <Tooltip title={r.relayed ? '当前通过 Relay 调用，停用将关闭该模型' : enabled ? '点击停用' : '点击启用'}>
              <Switch
                size="small"
                checked={enabled}
                checkedChildren="启用"
                unCheckedChildren="停用"
                loading={togglingId === r.id}
                onChange={(checked) => handleToggleStatus(r, checked)}
              />
            </Tooltip>}
            {hasPermi('aid:aidmodel:edit') && <Button type="link" size="small" icon={<EditOutlined />} onClick={() => onEdit(r)}>修改</Button>}
            <Tooltip title={provider?.integrationType === 'NEW_API' && r.protocol === 'openai-compatible-text' ? '实际生成一条短文本，会消耗少量额度' : undefined}>
              <Button type="link" size="small" icon={<ExperimentOutlined />} loading={testingId === r.id} onClick={() => handleTestModel(r)}>
                {provider?.integrationType === 'NEW_API' && ['openai-compatible-text', 'newapi-image'].includes(r.protocol || '') ? '实际测试' : '测试'}
              </Button>
            </Tooltip>
            {hasPermi('aid:aidmodel:remove') && <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={() => onDelete(r)}>下线</Button>}
          </Space>
        );
      }
    }
  ];

  return (
    <div className="model-table">
      <div className="model-table__header">
        <div className="model-table__identity">
          <div className="model-table__title">
          <h3 style={{ margin: 0 }}>{displayProviderName(provider.providerName)}</h3><Tag>{providerCategoryLabel(provider)}</Tag>
          <Tag>{provider.providerCode}</Tag>
          {provider.status === '1' && <Tag color="red">已停用</Tag>}
          </div>
          <span className="model-table__subtitle">模型配置 <span>·</span> {loading ? '加载中' : `当前 ${total} 个模型`}</span>
        </div>
        <Space size={8} wrap>
          {hasPermi('aid:aidmodel:edit') && canEditPools && <Button size="small" onClick={() => setMigrationOpen(true)}>模型统一迁移</Button>}
          {hasPermi('aid:aidmodel:edit') && canEditPools && <Button size="small" onClick={() => setMigrationHistoryOpen(true)}>迁移记录</Button>}
          {onOpenOverview && <Button icon={<GlobalOutlined />} onClick={onOpenOverview}>真实模型总览</Button>}
          <Button type="primary" icon={<PlusOutlined />} onClick={onAdd}>新增模型</Button>
        </Space>
      </div>
      <div className="model-table__filters" role="group" aria-label="筛选模型">
          <Select aria-label="模型分类" style={{ width: 120 }} placeholder="模型分类" allowClear value={query.modelType} onChange={(v) => onQueryChange({ ...query, modelType: v })} options={MODEL_TYPE_OPTIONS.map((o) => ({ label: o.label, value: o.value }))} />
          <Select aria-label="生成模式" style={{ width: 140 }} placeholder="生成模式" allowClear value={query.generateMode} onChange={(v) => onQueryChange({ ...query, generateMode: v })} options={GENERATE_MODE_OPTIONS.map((o) => ({ label: o.label, value: o.value }))} />
          <Select aria-label="输入要求" style={{ width: 120 }} placeholder="输入要求" allowClear value={query.inputRequirement} onChange={(v) => onQueryChange({ ...query, inputRequirement: v })} options={INPUT_REQUIREMENT_OPTIONS.map((o) => ({ label: o.label, value: o.value }))} />
          <Select
            aria-label="所属模型池"
            showSearch
            optionFilterProp="label"
            style={{ width: 150 }}
            placeholder="所属模型池"
            allowClear
            onOpenChange={(open) => { if (open) onOpenPoolOptions(); }}
            loading={!poolListing && !poolFailed}
            value={query.poolId}
            onChange={(v) => onQueryChange({ ...query, poolId: v ?? null })}
            options={[
              { label: '未绑定模型池', value: 'unbound' },
              ...(poolListing?.pools ?? []).map((pool) => ({ label: pool.funcName, value: pool.id }))
            ]}
          />
          <Input className="model-table__search" prefix={<SearchOutlined />} aria-label="搜索模型" placeholder="搜索模型名称或代码" allowClear maxLength={128} value={query.keyword} onChange={(e) => onKeywordChange(e.target.value)} />
      </div>
      <div className="model-table__toolbar">
        <span className="model-table__selection">{selectedModelIds.length > 0 ? `已选择 ${selectedModelIds.length} 个模型` : '模型列表'}
          {selectedModelIds.length > 0 && <Button type="link" size="small" onClick={() => onSelectionChange([])}>清空选择</Button>}
        </span>
        <Space size={8} wrap>
          {canEditPools && (
            <>
              <Tooltip title={poolActionDisabledReason}>
              <Button size="small" icon={<LinkOutlined />} disabled={Boolean(poolActionDisabledReason) || poolBindingLoading || selectedModelIds.length === 0} onClick={() => onOpenPoolBinding('bind')}>
                绑定模型池
              </Button>
              </Tooltip>
              <Tooltip title={poolActionDisabledReason}>
              <Button size="small" icon={<DisconnectOutlined />} disabled={Boolean(poolActionDisabledReason) || poolBindingLoading || selectedModelIds.length === 0} onClick={() => onOpenPoolBinding('unbind')}>
                移出模型池
              </Button>
              </Tooltip>
            </>
          )}
        </Space>
      </div>
      {failed && <Alert type="error" showIcon message="模型列表加载失败" action={<Button onClick={onRetry}>重试</Button>} />}
      {poolFailed && !poolListing && <Alert type="warning" showIcon message="模型池加载失败" action={<Button onClick={onRetryPool}>重试</Button>} />}
      <div ref={setScrollContainer} className="model-table__scroll" role="region" aria-label="供应商模型列表" tabIndex={0}>
      <Table
        rowKey="id"
        size="small"
        loading={loading}
        dataSource={list}
        rowClassName={(row) => row.relayed ? 'model-table__row--relayed' : ''}
        columns={columns}
        scroll={{ x: 1660 }}
        sticky={{ offsetScroll: 0, getContainer: () => scrollContainer || window }}
        pagination={false}
        rowSelection={canEditPools ? {
          selectedRowKeys: selectedModelIds,
          preserveSelectedRowKeys: true,
          onChange: (keys) => onSelectionChange(keys.map(Number)),
          getCheckboxProps: () => ({ disabled: loading || poolBindingLoading })
        } : undefined}
      />
      </div>
      {total > pageSize && <Pagination size="small" current={page} total={total} pageSize={pageSize}
        showSizeChanger={false} onChange={onPageChange} style={{ alignSelf: 'flex-end', padding: '12px 16px' }} />}
      <ModelMigrationModal open={migrationOpen} onClose={() => setMigrationOpen(false)} onComplete={onMigrationComplete} />
      <ModelMigrationHistory open={migrationHistoryOpen} onClose={() => setMigrationHistoryOpen(false)} onComplete={onMigrationComplete} />
      {dialogs}
    </div>
  );
}
