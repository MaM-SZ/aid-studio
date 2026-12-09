import type { Provider } from './types';

export const isOfficialRelay = (provider?: Partial<Provider> | null) => provider?.providerCode === 'visual_aid_official';

export function displayProviderName(name?: string | null): string {
  const label = name?.trim() || '';
  return /^视觉[\s·・]*AID(?:\s*官方中转(?:站)?)?$/i.test(label) ? '官方中转' : label;
}

export function displayRelayModelName(name: string): string {
  return /^(?:视觉[\s·・]*)?AID\s*视频高清$/i.test(name.trim()) ? '视频高清' : name;
}

export type ProviderCategory = 'AID' | 'AGGREGATOR' | 'OFFICIAL';
export const PROVIDER_CATEGORIES: { value: ProviderCategory; label: string; description: string }[] = [
  { value: 'AID', label: '官方中转服务', description: '使用 Relay 中转站' },
  { value: 'AGGREGATOR', label: '三方聚合', description: '通过聚合服务商接入模型' },
  { value: 'OFFICIAL', label: '官方厂商', description: '直接对接模型原厂' }
];

export function providerCategory(provider?: Partial<Provider> | null): ProviderCategory {
  if (isOfficialRelay(provider)) return 'AID';
  return provider?.providerCategory === 'OFFICIAL' ? 'OFFICIAL' : 'AGGREGATOR';
}

export function providerCategoryLabel(provider?: Partial<Provider> | null): string {
  return PROVIDER_CATEGORIES.find((category) => category.value === providerCategory(provider))!.label;
}

export function compareProviders(a: Provider, b: Provider): number {
  const rank = (provider: Provider) => PROVIDER_CATEGORIES.findIndex((group) => group.value === providerCategory(provider));
  const group = rank(a) - rank(b);
  return group || (a.displayOrder ?? 100) - (b.displayOrder ?? 100) || a.id - b.id;
}
