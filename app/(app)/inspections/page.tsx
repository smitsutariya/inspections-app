import { createClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import InspectionsTable from './InspectionsTable'

export default async function InspectionsPage({
  searchParams,
}: {
  searchParams: { status?: string; type?: string; property?: string }
}) {
  const supabase = createClient()

  let query = supabase
    .from('inspections')
    .select(`
      *,
      unit:units(unit_number, property:properties(name, id)),
      property:properties(name)
    `)
    .order('created_at', { ascending: false })

  if (searchParams.status)   query = query.eq('status',      searchParams.status)
  if (searchParams.type)     query = query.eq('type',        searchParams.type)
  if (searchParams.property) query = query.eq('property_id', searchParams.property)

  const { data: inspections } = await query

  const filterTypes    = ['', 'move_in', 'move_out'] as const
  const filterStatuses = ['', 'draft', 'in_progress', 'pending_tenant', 'pending_pm', 'complete'] as const

  const typeLabel: Record<string, string> = {
    '': 'All Types', move_in: 'Move-In', move_out: 'Move-Out',
  }
  const statusLabel: Record<string, string> = {
    '': 'All', draft: 'Draft', in_progress: 'In Progress',
    pending_tenant: 'Pending Tenant', pending_pm: 'Pending PM', complete: 'Complete',
  }

  return (
    <div className="p-7">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-serif text-2xl" style={{ color: '#123C3F' }}>Inspections</h1>
          <p className="text-sm mt-0.5" style={{ color: '#4d7073' }}>
            {inspections?.length ?? 0} total
          </p>
        </div>
        <Link href="/inspections/new" className="btn-primary flex items-center gap-2">
          <Plus size={15} /> New Inspection
        </Link>
      </div>

      {/* Filters */}
      <div className="flex gap-2 mb-5 flex-wrap">
        {filterTypes.map(t => (
          <Link
            key={t}
            href={t ? `/inspections?type=${t}` : '/inspections'}
            className="px-3 py-1.5 rounded-lg text-xs border transition-colors"
            style={{
              background: (searchParams.type === t || (!searchParams.type && !t)) ? '#123C3F' : '#FCFCFD',
              color:      (searchParams.type === t || (!searchParams.type && !t)) ? '#fff'    : '#4d7073',
              borderColor:(searchParams.type === t || (!searchParams.type && !t)) ? '#123C3F' : 'rgba(18,60,63,0.15)',
            }}
          >
            {typeLabel[t]}
          </Link>
        ))}

        <span style={{ width: 1, background: 'rgba(18,60,63,0.12)', margin: '0 4px' }} />

        {filterStatuses.map(s => (
          <Link
            key={s}
            href={s ? `/inspections?status=${s}` : '/inspections'}
            className="px-3 py-1.5 rounded-lg text-xs border transition-colors"
            style={{
              background: (searchParams.status === s || (!searchParams.status && !s)) ? '#123C3F' : '#FCFCFD',
              color:      (searchParams.status === s || (!searchParams.status && !s)) ? '#fff'    : '#4d7073',
              borderColor:(searchParams.status === s || (!searchParams.status && !s)) ? '#123C3F' : 'rgba(18,60,63,0.15)',
            }}
          >
            {statusLabel[s]}
          </Link>
        ))}
      </div>

      <InspectionsTable inspections={inspections ?? []} />
    </div>
  )
}
