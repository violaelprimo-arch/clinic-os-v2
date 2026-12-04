import { redirect } from 'next/navigation'

export default async function LegacyExpensesRedirectPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  redirect(`/clinic/${encodeURIComponent(slug)}/admin/accounts?tab=expenses`)
}
