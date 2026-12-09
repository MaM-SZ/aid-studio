import { SettingOutlined } from '@ant-design/icons';
import { App, Button, Modal, Space, Switch, Tag, Typography } from 'antd';
import { useState } from 'react';
import { getModelDisplaySettings, saveModelDisplaySettings } from '@/api/aid/aimanage';
import { useAuth } from '@/hooks/useAuth';

const SWITCH_LABEL = '在模型下拉菜单中显示供应商名称';

export default function ModelDisplaySettings() {
  const { hasPermi } = useAuth();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showProviderName, setShowProviderName] = useState<boolean>();

  if (!hasPermi('aidconfig:aidconfig:edit')) return null;

  const openSettings = async () => {
    setLoading(true);
    try {
      const { data } = await getModelDisplaySettings();
      if (data) setShowProviderName(data.showProviderName);
    } catch {
      // 请求层已提示错误，可以再次点击按钮重试。
    } finally {
      setLoading(false);
    }
  };

  const saveSettings = async () => {
    if (showProviderName === undefined || saving) return;
    setSaving(true);
    try {
      await saveModelDisplaySettings({ showProviderName });
      setShowProviderName(undefined);
      message.success('用户端展示设置已保存');
    } catch {
      // 请求层已提示错误，保留本次选择以便重试。
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="aimanage-display-settings">
      <Tag>全站生效</Tag>
      <Button icon={<SettingOutlined />} loading={loading} onClick={() => void openSettings()}>
        用户端展示
      </Button>
      <Modal
        title="用户端展示"
        open={showProviderName !== undefined}
        onCancel={() => setShowProviderName(undefined)}
        onOk={() => void saveSettings()}
        okText="保存"
        confirmLoading={saving}
        cancelButtonProps={{ disabled: saving }}
        closable={!saving}
        maskClosable={!saving}
        keyboard={!saving}
      >
        <Space direction="vertical" size={8}>
          <Space>
            <Switch aria-label={SWITCH_LABEL} checked={showProviderName} disabled={saving} onChange={setShowProviderName} />
            <span>{SWITCH_LABEL}</span>
          </Space>
          <Typography.Text type="secondary">关闭后，首页和画布的模型下拉菜单只显示模型名称。</Typography.Text>
        </Space>
      </Modal>
    </div>
  );
}
