import type { Metadata } from 'next'
import { PrivacyPage } from '@/components/landing/PrivacyPage'

export const metadata: Metadata = {
  title: 'سياسة الخصوصية وملكية البيانات | Yalla Clinic',
  description: 'بيانات مرضى العيادة ملك العيادة: مين بيشوفها، محفوظة فين، وإزاي تنزلها أو تمسحها.',
}

export default function Page() {
  return <PrivacyPage />
}
