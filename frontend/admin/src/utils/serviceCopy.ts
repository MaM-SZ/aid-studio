/** 统一后台展示旧版接口及历史数据中的服务商提示。 */
export function serviceCopy(text: string): string {
  return text.replace(/上游/g, '服务商');
}
