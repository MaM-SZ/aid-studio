import { Space, Tag, Tooltip } from 'antd';
import { getLabelByValue, INPUT_REQUIREMENT_OPTIONS } from '@/utils/enums';
import type { Model } from './types';

export default function ModelInputOverview({ model }: { model: Model }) {
  const rows = (model.capabilities ?? []).filter(cap => cap.enabled && cap.inputDescriptions?.length);
  const summary = model.inputRequirement && getLabelByValue(INPUT_REQUIREMENT_OPTIONS, model.inputRequirement);
  if (!rows.length) return summary ? <Tag>{summary}</Tag> : <span>—</span>;
  const labels = [...new Set(rows.flatMap(cap => cap.inputDescriptions!))];
  const details = <div className="billing-overview__tooltip">
    {rows.map(cap => <div className="billing-overview__tooltip-route" key={cap.code}>
      <strong>{cap.label || cap.code}</strong>
      {cap.inputDescriptions!.map(description => <div key={description}>{description}</div>)}
    </div>)}
  </div>;
  return <Tooltip title={details} placement="left" trigger={['hover', 'focus', 'click']}>
    <div className="billing-overview" tabIndex={0} aria-label={'输入要求：' + (summary || labels.join('，'))}>
      <Space size={[0, 4]} wrap>
        {labels.slice(0, 2).map(label => <Tag key={label}>{label}</Tag>)}
        {labels.length > 2 && <Tag>+{labels.length - 2}</Tag>}
      </Space>
    </div>
  </Tooltip>;
}
