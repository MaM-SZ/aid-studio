import { Suspense } from 'react'
import { HomeMediaTasksPage } from '@/components/home/generation/HomeMediaTasksPage'

export const metadata = { title: '图片生成' }

export default function Page() {
  return <Suspense fallback={null}><HomeMediaTasksPage kind="image" /></Suspense>
}
