import React, { useState } from 'react';
import { Button, Image, Modal, Space, Tag, Typography } from 'antd';
import { PlayCircleOutlined } from '@ant-design/icons';
import CrudPage, { type CrudConfig } from '@/components/CrudPage';
import ImageUpload from '@/components/ImageUpload';
import {
  listPromptlib, getPromptlib, addPromptlib, updatePromptlib, delPromptlib
} from '@/api/aid/promptlib';
import {
  PROMPT_TYPE_OPTIONS, ENABLE_STATUS_OPTIONS, getLabelByValue, getAntdTagColor
} from '@/utils/enums';

const filterCategories = [
  ...PROMPT_TYPE_OPTIONS,
  { label: '视频风格（旧分类）', value: 'style' },
  { label: '镜头语言（旧分类）', value: 'camera' },
  { label: '主体描述（旧分类）', value: 'subject' }
];

function categoryLabel(value: string) {
  return filterCategories.find((option) => option.value === value)?.label
    ?? (value ? `旧分类（${value}）` : '未分类');
}

function isVideoPreview(src: string) {
  return /\.(mp4|webm|mov|m4v)(?:[?#]|$)/i.test(src);
}

function PromptMedia({ src: storedUrl, compact = false }: { src?: string; compact?: boolean }) {
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const src = storedUrl && /^\/aid\/storyboard\/img\//.test(storedUrl)
    ? `${String(import.meta.env.VITE_APP_BASE_API || '').replace(/\/$/, '')}/profile${storedUrl}`
    : storedUrl;
  if (!src || failed) {
    return <Typography.Text type="secondary">{failed ? '预览加载失败' : '无预览'}</Typography.Text>;
  }
  if (!isVideoPreview(src)) {
    return <Image src={src} alt="素材预览" loading="lazy" preview={!compact} onError={() => setFailed(true)}
      width={compact ? 40 : 160} height={compact ? 40 : undefined}
      style={{ objectFit: 'cover', borderRadius: 4 }} />;
  }
  if (!compact) return <video src={src} aria-label="素材视频预览" controls playsInline preload="metadata"
    onError={() => setFailed(true)} style={{ display: 'block', width: '100%', maxHeight: 360 }} />;
  return (
    <>
      <Button size="small" icon={<PlayCircleOutlined />} onClick={() => setPlaying(true)}>预览视频</Button>
      <Modal title="素材预览" open={playing} onCancel={() => setPlaying(false)} footer={null}>
        {playing && <PromptMedia src={src} />}
      </Modal>
    </>
  );
}

function PromptCoverInput({ value, onChange }: { value?: string; onChange?: (next: string) => void }) {
  if (value && isVideoPreview(value)) {
    return <Space>
      <PromptMedia key={value} src={value} compact />
      <Button onClick={() => onChange?.('')}>移除预览</Button>
    </Space>;
  }
  return <ImageUpload value={value} onChange={onChange} maxCount={1} />;
}

const config: CrudConfig = {
  title: '提示词素材库',
  permPrefix: 'aid:promptlib',
  rowKey: 'id',
  modalWidth: 760,
  viewable: true,
  api: {
    list: listPromptlib,
    get: getPromptlib,
    add: addPromptlib,
    update: updatePromptlib,
    remove: delPromptlib,
    exportUrl: '/aid/promptlib/export'
  },
  searchFields: [
    { name: 'userId', label: '用户ID', type: 'input', placeholder: '0为官方预设' },
    { name: 'promptType', label: '分类', type: 'select', options: filterCategories },
    { name: 'promptName', label: '提示词名称', type: 'input' },
    { name: 'status', label: '状态', type: 'select', options: ENABLE_STATUS_OPTIONS }
  ],
  columns: [
    { title: 'ID', dataIndex: 'id', width: 80 },
    { title: '用户ID', dataIndex: 'userId', width: 110, render: (v: any) => v == 0 ? '官方预设' : v },
    { title: '分类', dataIndex: 'promptType', width: 145, render: categoryLabel },
    { title: '名称', dataIndex: 'promptName', width: 140 },
    { title: '预览', dataIndex: 'coverUrl', width: 120, render: (src: string) => <PromptMedia key={src} src={src} compact /> },
    { title: '排序', dataIndex: 'sortOrder', width: 80 },
    { title: '状态', dataIndex: 'status', width: 100, render: (v: string) => <Tag color={getAntdTagColor(ENABLE_STATUS_OPTIONS, v)}>{getLabelByValue(ENABLE_STATUS_OPTIONS, v)}</Tag> },
    { title: '创建时间', dataIndex: 'createTime', dateFormat: true, width: 160 }
  ],
  formFields: [
    { name: 'userId', label: '所属用户ID', type: 'number', required: true, placeholder: '0=官方预设' },
    { name: 'promptType', label: '提示词分类', type: 'select', options: PROMPT_TYPE_OPTIONS, required: true,
      viewRender: categoryLabel },
    { name: 'promptName', label: '提示词名称', required: true, maxLength: 100 },
    { name: 'promptContent', label: '提示词内容', type: 'textarea', required: true, span: 24, maxLength: 5000 },
    { name: 'coverUrl', label: '预览素材', type: 'custom', span: 24, render: () => <PromptCoverInput />,
      viewRender: (src: string) => <PromptMedia key={src} src={src} /> },
    { name: 'sortOrder', label: '排序', type: 'number', initialValue: 0 },
    { name: 'status', label: '状态', type: 'select', options: ENABLE_STATUS_OPTIONS, initialValue: '0' },
    { name: 'remark', label: '备注', type: 'textarea', span: 24 }
  ]
};

export default function Page() {
  return <CrudPage config={config} />;
}
