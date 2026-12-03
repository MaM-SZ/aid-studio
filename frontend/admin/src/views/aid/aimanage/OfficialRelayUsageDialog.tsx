import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BarChartOutlined, ReloadOutlined, WalletOutlined } from '@ant-design/icons';
import { Alert, Button, Modal, Skeleton, Typography, theme } from 'antd';
import { request } from '@/utils/request';
import './OfficialRelayUsageDialog.css';

interface Usage {
  remaining?: number;
  unlimited?: boolean;
  total?: number;
  used?: number;
  usageUnit?: string;
  remainingCny?: number;
  totalCny?: number;
  usedCny?: number;
}

interface Snapshot {
  usage: Usage;
  checkedAt: number;
}

const numberFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
const cnyFormat = new Intl.NumberFormat('zh-CN', {
  style: 'currency', currency: 'CNY', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 6,
});
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const hasAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function QuotaValue({ value, unit }: { value: number; unit: string }) {
  return <>{numberFormat.format(value)} <span className="relay-usage__unit">{unit}</span></>;
}

export default function OfficialRelayUsageDialog({ open, endpoint, keyHint, onClose }: {
  open: boolean;
  endpoint: string;
  keyHint?: string;
  onClose: () => void;
}) {
  return (
    <Modal title="Relay 额度与用量" open={open} onCancel={onClose} footer={null}
      width={720} className="relay-usage-dialog" destroyOnClose
      styles={{ body: { maxHeight: 'calc(100dvh - 132px)', overflowY: 'auto' } }}>
      {open && <UsageContent key={endpoint} endpoint={endpoint} keyHint={keyHint} />}
    </Modal>
  );
}

function UsageContent({ endpoint, keyHint }: { endpoint: string; keyHint?: string }) {
  const { token } = theme.useToken();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const activeRequest = useRef<AbortController>();

  const refresh = useCallback(async () => {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const response = await request({ url: endpoint + '/usage', method: 'get',
        signal: controller.signal, errorFeedback: 'caller' }) as unknown as { data?: Usage };
      if (controller.signal.aborted) return;
      if (!response.data) throw new Error('用量数据缺失');
      setSnapshot({ usage: response.data, checkedAt: Date.now() });
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = undefined;
        setLoading(false);
      }
    }
  }, [endpoint]);

  useEffect(() => {
    void refresh();
    return () => {
      const pending = activeRequest.current;
      activeRequest.current = undefined;
      pending?.abort();
    };
  }, [refresh]);

  const usage = snapshot?.usage;
  const unit = usage?.usageUnit || '计费配额';
  const showRemaining = usage?.unlimited === true || hasAmount(usage?.remaining);
  const showTotal = usage?.unlimited !== true && hasAmount(usage?.total);
  const hasOverview = showRemaining || showTotal || hasAmount(usage?.used);

  return (
    <div className="relay-usage" aria-busy={loading} style={{
      '--usage-border': token.colorBorderSecondary,
      '--usage-surface': token.colorFillAlter,
      '--usage-accent': token.colorPrimary,
      '--usage-accent-bg': token.colorPrimaryBg,
      '--usage-accent-border': token.colorPrimaryBorder,
      '--usage-secondary': token.colorTextSecondary,
      '--usage-radius': token.borderRadiusLG + 'px',
    } as React.CSSProperties}>
      <div className="relay-usage__toolbar">
        <div className="relay-usage__source">
          <span>当前 API Key</span>
          {keyHint && <Typography.Text code>{keyHint}</Typography.Text>}
        </div>
        <div className="relay-usage__refresh">
          {snapshot && <time dateTime={new Date(snapshot.checkedAt).toISOString()}>
            更新于 {timeFormat.format(snapshot.checkedAt)}
          </time>}
          <Button icon={<ReloadOutlined />} loading={loading} onClick={refresh}>刷新</Button>
        </div>
      </div>
      {failed && <Alert type={snapshot ? 'warning' : 'error'} showIcon
        message={snapshot ? '刷新失败，显示上次查询结果' : '额度与用量查询失败'}
        action={<Button size="small" onClick={refresh}>重试</Button>} />}
      {!usage && loading && <Skeleton active title paragraph={{ rows: 2 }} />}
      {usage && !hasOverview && <Alert type="info" showIcon message="当前 Key 未返回额度信息" />}
      {usage && hasOverview && (
        <section className="relay-usage__overview" aria-label="Key 额度概览">
          {showRemaining && <div className="relay-usage__card relay-usage__card--primary">
            <div className="relay-usage__label"><WalletOutlined />可用额度</div>
            <div className="relay-usage__value">
              {usage.unlimited === true ? '不限额' :
                hasAmount(usage.remaining) && <QuotaValue value={usage.remaining} unit={unit} />}
            </div>
            {usage.unlimited !== true && <CnyValue value={usage.remainingCny} />}
          </div>}
          {hasAmount(usage.used) && <div className="relay-usage__card">
            <div className="relay-usage__label"><BarChartOutlined />已用额度</div>
            <div className="relay-usage__value"><QuotaValue value={usage.used} unit={unit} /></div>
            <CnyValue value={usage.usedCny} />
          </div>}
          {showTotal && hasAmount(usage.total) && <div className="relay-usage__card">
            <div className="relay-usage__label">总额度</div>
            <div className="relay-usage__value"><QuotaValue value={usage.total} unit={unit} /></div>
            <CnyValue value={usage.totalCny} />
          </div>}
        </section>
      )}
    </div>
  );
}

function CnyValue({ value }: { value?: number }) {
  return <div className="relay-usage__amount">{hasAmount(value) ? cnyFormat.format(value) : '人民币金额暂不可换算'}</div>;
}
