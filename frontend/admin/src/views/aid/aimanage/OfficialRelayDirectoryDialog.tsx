import { displayProviderName, displayRelayModelName } from './providerCategory';
import { useState } from 'react';
import { Button, Checkbox, Input, Modal, Space, Table, Tag, Typography } from 'antd';
import type { RelayRow } from './OfficialRelayTable';

interface DisplayChange {
  modelId: string;
  expectedVersion: number;
  displayed: boolean;
}

export default function OfficialRelayDirectoryDialog({ rows, canManage, busy, onClose, onSync, onSave }: {
  rows: RelayRow[];
  canManage: boolean;
  busy: boolean;
  onClose: () => void;
  onSync: () => Promise<void>;
  onSave: (changes: DisplayChange[]) => Promise<void>;
}) {
  const [keyword, setKeyword] = useState('');
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const directory = rows.filter(row => row.authorized || row.displayed || row.selected || row.kind === 'OWN');
  const changes = directory.flatMap(row => {
    const id = row.modelId;
    if (!id || draft[id] == null || draft[id] === row.displayed) return [];
    return [{ modelId: id, expectedVersion: row.version, displayed: draft[id] }];
  });
  const term = keyword.trim().toLocaleLowerCase();
  const filtered = directory.filter(row => !term || [row.name, row.upstreamModel, row.owner]
    .some(value => value?.toLocaleLowerCase().includes(term)));
  const editable = (row: RelayRow) => row.kind !== 'OWN' && !!row.modelId && !row.selected
    && (row.authorized || row.displayed);
  const selectable = filtered.filter(row => row.authorized && editable(row));
  const checkedCount = selectable.filter(row => draft[row.modelId!] ?? row.displayed).length;

  return (
    <Modal title="当前 Key 的模型目录" open width={780} onCancel={busy ? undefined : onClose}
      closable={!busy} maskClosable={!busy} keyboard={!busy} footer={[
        <Button key="close" disabled={busy} onClick={onClose}>{canManage ? '取消' : '关闭'}</Button>,
        canManage && <Button key="save" type="primary" loading={busy} disabled={changes.length === 0}
          onClick={() => void onSave(changes)}>保存展示设置</Button>,
      ]}>
      <Space direction="vertical" style={{ width: '100%' }}>
        <Typography.Text type="secondary">
          已匹配的官方型号默认展示。勾选或取消勾选后保存展示设置。使用中转的模型保持展示。
        </Typography.Text>
        <Space wrap>
          <Input.Search aria-label="搜索 Key 目录" placeholder="搜索模型或厂商" allowClear
            value={keyword} onChange={event => setKeyword(event.target.value)} />
          {canManage && <Button disabled={busy} onClick={() => {
            setDraft({});
            void onSync();
          }}>重新同步</Button>}
          {canManage && <Checkbox disabled={busy || selectable.length === 0}
            checked={selectable.length > 0 && checkedCount === selectable.length}
            indeterminate={checkedCount > 0 && checkedCount < selectable.length}
            onChange={event => {
              const displayed = event.target.checked;
              setDraft(current => ({
                ...current,
                ...Object.fromEntries(selectable.map(row => [row.modelId!, displayed])),
              }));
            }}>全选当前筛选结果</Checkbox>}
        </Space>
        <Table<RelayRow> size="small" rowKey={row => row.upstreamModel} dataSource={filtered} loading={busy}
          pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
          columns={[
            { title: '模型', key: 'model', render: (_, row) => <Space direction="vertical" size={0}>
              <Typography.Text strong>{displayRelayModelName(row.name)}</Typography.Text>
              <Typography.Text type="secondary">{row.upstreamModel}</Typography.Text>
            </Space> },
            { title: '归属厂商', key: 'owner', render: (_, row) => displayProviderName(row.owner) || '待匹配' },
            { title: '状态', key: 'status', render: (_, row) => <Tag color={row.authorized ? 'green' : undefined}>
              {row.authorized && row.modelId ? '当前 Key 已授权' :
                (row.authorized ? '待匹配原模型' : '当前 Key 未授权')}
            </Tag> },
            { title: '在列表展示', key: 'displayed', render: (_, row) => {
              if (row.kind === 'OWN') return <Typography.Text type="secondary">始终展示</Typography.Text>;
              if (!row.modelId) return '—';
              const id = row.modelId;
              return <Checkbox
                aria-label={displayRelayModelName(row.name) + '在列表展示'}
                checked={draft[id] ?? (row.displayed || row.selected)}
                disabled={!canManage || busy || !editable(row)}
                onChange={event => {
                  const checked = event.target.checked;
                  setDraft(current => ({ ...current, [id]: checked }));
                }} />;
            } },
          ]}
        />
      </Space>
    </Modal>
  );
}
