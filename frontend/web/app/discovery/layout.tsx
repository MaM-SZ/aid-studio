import type { Metadata } from 'next'

const title = '内容预览'
const description = '预览案例广场的发现作品。'

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  openGraph: { title, description, type: 'website', locale: 'zh_CN' },
  twitter: { card: 'summary', title, description },
  robots: { index: false, follow: false }
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
