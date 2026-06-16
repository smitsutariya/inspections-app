'use client'
import { useState, useRef, useCallback, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import {
  ChevronDown, ChevronUp, Save, FileCheck,
  Info, AlertTriangle, HelpCircle, X
} from 'lucide-react'
import SignaturePad from './SignaturePad'
import DepositCalculator from './DepositCalculator'
import AuditLogView from './AuditLogView'

const CODES: { code: string; label: string }[] = [
  { code: 'satisfactory', label: 'OK' },
  { code: 'cleaning',     label: 'C'  },
  { code: 'damaged',      label: 'D'  },
  { code: 'painting',     label: 'P'  },
  { code: 'missing',      label: 'M'  },
  { code: 'wear_tear',    label: 'W'  },
  { code: 'stained',      label: 'S'  },
]

const CODE_COLORS: Record<string, string> = {
  satisfactory: 'bg-green-500 border-green-500 text-white',
  cleaning:     'bg-blue-500  border-blue-500  text-white',
  damaged:      'bg-red-500   border-red-500   text-white',
  painting:     'bg-amber-500 border-amber-500 text-white',
  missing:      'bg-purple-500 border-purple-500 text-white',
  wear_tear:    'bg-gray-500  border-gray-500  text-white',
  stained:      'bg-orange-500 border-orange-500 text-white',
}

const STATUS_INFO: Record<string, { label: string; color: string }> = {
  draft:          { label: 'Draft',          color: 'badge-gray'    },
  in_progress:    { label: 'In Progress',    color: 'badge-info'    },
  pending_tenant: { label: 'Pending Tenant', color: 'badge-warn'    },
  pending_pm:     { label: 'Pending PM',     color: 'badge-warn'    },
  complete:       { label: 'Complete',       color: 'badge-success' },
}

type Tab = 'form' | 'deposit' | 'signatures' | 'audit'

interface Props {
  inspection: any
  sections: any[]
  photos: any[]
  deposit: any
  auditLogs: any[]
  moveInResponses: Record<string, any> | null
  moveInInspection: any | null
  moveInDeposit: any | null
}

export default function InspectionDetail({
  inspection, sections, photos, deposit, auditLogs,
  moveInResponses, moveInInspection, moveInDeposit,
}: Props) {
  const supabase = createClient()
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<Tab>('form')
  const [responses, setResponses] = useState<Record<string, any>>(() => {
    const map: Record<string, any> = {}
    sections.forEach((s: any) => s.items?.forEach((item: any) => {
      if (item.response) map[item.id] = item.response
    }))
    return map
  })
  // Sections that are collapsed by default (less commonly filled, keep form tidy)
  const DEFAULT_COLLAPSED = ['Stairwell & Hall', '3rd Bedroom']
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => {
    const set = new Set<string>()
    sections.forEach((s: any) => { if (DEFAULT_COLLAPSED.includes(s.name)) set.add(s.id) })
    return set
  })
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const debounceRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const isMoveOut = inspection.type === 'move_out'
  const isLocked  = inspection.locked

  // ── Per-section initials ─────────────────────────────────────────────────
  // Key: section_id → { landlord, tenant }
  const [sectionInitials, setSectionInitials] =
    useState<Record<string, { landlord: string; tenant: string }>>({})
  const [moveInSectionInitials, setMoveInSectionInitials] =
    useState<Record<string, { landlord: string; tenant: string }>>({})

  useEffect(() => {
    // Load this inspection's initials
    supabase
      .from('inspection_section_initials')
      .select('section_id, landlord_initials, tenant_initials')
      .eq('inspection_id', inspection.id)
      .then(({ data }) => {
        if (!data) return
        const map: Record<string, { landlord: string; tenant: string }> = {}
        data.forEach((r: any) => { map[r.section_id] = { landlord: r.landlord_initials, tenant: r.tenant_initials } })
        setSectionInitials(map)
      })

    // For move-out: also load the linked move-in inspection's initials (read-only reference)
    if (isMoveOut && inspection.move_in_inspection_id) {
      supabase
        .from('inspection_section_initials')
        .select('section_id, landlord_initials, tenant_initials')
        .eq('inspection_id', inspection.move_in_inspection_id)
        .then(({ data }) => {
          if (!data) return
          const map: Record<string, { landlord: string; tenant: string }> = {}
          data.forEach((r: any) => { map[r.section_id] = { landlord: r.landlord_initials, tenant: r.tenant_initials } })
          setMoveInSectionInitials(map)
        })
    }
  }, [inspection.id])

  const handleInitialsChange = useCallback((sectionId: string, field: 'landlord' | 'tenant', value: string) => {
    setSectionInitials(prev => ({
      ...prev,
      [sectionId]: { ...prev[sectionId], [field]: value.toUpperCase().slice(0, 4) },
    }))
  }, [])

  const saveInitials = useCallback(async (sectionId: string) => {
    if (isLocked) return
    const initials = sectionInitials[sectionId] ?? { landlord: '', tenant: '' }
    await supabase
      .from('inspection_section_initials')
      .upsert(
        {
          inspection_id:    inspection.id,
          section_id:       sectionId,
          landlord_initials: initials.landlord,
          tenant_initials:  initials.tenant,
          updated_at:       new Date().toISOString(),
        },
        { onConflict: 'inspection_id,section_id' }
      )
  }, [inspection.id, isLocked, sectionInitials])

  // ── OK-All: mark every item in a section satisfactory in one click ───────
  const [bulkPMInitials, setBulkPMInitials] = useState('')
  const [bulkTenantInitials, setBulkTenantInitials] = useState('')
  const [initialAllMsg, setInitialAllMsg] = useState('')

  const okAllSection = useCallback(async (sectionItems: any[]) => {
    if (isLocked) return
    const field = isMoveOut ? 'move_out_code' : 'move_in_code'

    // Update local state immediately
    setResponses(prev => {
      const next = { ...prev }
      sectionItems.forEach((item: any) => {
        next[item.id] = { ...(prev[item.id] ?? {}), [field]: 'satisfactory', item_id: item.id }
      })
      return next
    })

    // Batch upsert to DB
    await supabase.from('inspection_responses').upsert(
      sectionItems.map((item: any) => ({
        inspection_id: inspection.id,
        item_id: item.id,
        ...(responses[item.id] ?? {}),
        [field]: 'satisfactory',
      })),
      { onConflict: 'inspection_id,item_id' }
    )
  }, [inspection.id, isLocked, isMoveOut, responses, supabase])

  // ── Initial-All: apply initials to every section with ≥1 graded item ────
  const handleInitialAllCompleted = useCallback(async () => {
    if (!bulkPMInitials && !bulkTenantInitials) return
    const field = isMoveOut ? 'move_out_code' : 'move_in_code'

    const completedIds = sections
      .filter((s: any) => s.items?.some((item: any) => responses[item.id]?.[field]))
      .map((s: any) => s.id)

    if (completedIds.length === 0) {
      setInitialAllMsg('No graded sections found yet.')
      setTimeout(() => setInitialAllMsg(''), 3000)
      return
    }

    setSectionInitials(prev => {
      const next = { ...prev }
      completedIds.forEach(id => {
        next[id] = {
          landlord: bulkPMInitials  || prev[id]?.landlord || '',
          tenant:   bulkTenantInitials || prev[id]?.tenant   || '',
        }
      })
      return next
    })

    await supabase.from('inspection_section_initials').upsert(
      completedIds.map(id => ({
        inspection_id:    inspection.id,
        section_id:       id,
        landlord_initials: bulkPMInitials,
        tenant_initials:  bulkTenantInitials,
        updated_at:       new Date().toISOString(),
      })),
      { onConflict: 'inspection_id,section_id' }
    )

    setInitialAllMsg(`✓ Initials applied to ${completedIds.length} section${completedIds.length !== 1 ? 's' : ''}`)
    setTimeout(() => setInitialAllMsg(''), 3000)
  }, [bulkPMInitials, bulkTenantInitials, inspection.id, isMoveOut, responses, sections, supabase])

  const toggleSection = (id: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const updateResponse = useCallback(async (itemId: string, field: string, value: string) => {
    if (isLocked) return
    setResponses(prev => ({
      ...prev,
      [itemId]: { ...prev[itemId], [field]: value, item_id: itemId },
    }))
    clearTimeout(debounceRef.current[itemId])
    debounceRef.current[itemId] = setTimeout(async () => {
      const current = responses[itemId] ?? {}
      await supabase
        .from('inspection_responses')
        .upsert(
          { inspection_id: inspection.id, item_id: itemId, ...current, [field]: value },
          { onConflict: 'inspection_id,item_id' }
        )
      const { data: { user } } = await supabase.auth.getUser()
      await supabase.from('audit_logs').insert({
        inspection_id: inspection.id,
        user_id: user?.id,
        action: 'field_changed',
        details: { item_id: itemId, field, value },
      })
    }, 800)
  }, [inspection.id, isLocked, responses])

  const handleSave = async () => {
    setSaving(true)
    await supabase
      .from('inspections')
      .update({ status: 'in_progress', updated_at: new Date().toISOString() })
      .eq('id', inspection.id)
    setSaveMsg('Saved!')
    setTimeout(() => setSaveMsg(''), 2000)
    setSaving(false)
    router.refresh()
  }

  const property = inspection.unit?.property
  const fileName = `Unit ${inspection.unit?.unit_number} – ${property?.name} – Condition Inspection Report (${isMoveOut ? 'Move Out' : 'Move In'})`

  const tabs: { id: Tab; label: string }[] = [
    { id: 'form',       label: 'Inspection Rooms' },
    { id: 'deposit',    label: 'Deposit Statement' },
    { id: 'signatures', label: 'Signatures'        },
    { id: 'audit',      label: 'Audit Log'         },
  ]

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div
        className="px-7 py-4 flex items-center justify-between flex-shrink-0"
        style={{ background: '#FCFCFD', borderBottom: '1px solid rgba(18,60,63,0.1)' }}
      >
        <div>
          <div className="flex items-center gap-2 mb-0.5">
            <h1 style={{ fontFamily: 'Lora, serif', fontSize: 17, color: '#123C3F' }}>{fileName}</h1>
            <span className={STATUS_INFO[inspection.status]?.color ?? 'badge-gray'}>
              {STATUS_INFO[inspection.status]?.label}
            </span>
            {isMoveOut && <span className="badge-warn">Move-Out</span>}
          </div>
          <p className="text-xs" style={{ color: '#4d7073' }}>
            {inspection.tenant_name} &nbsp;·&nbsp; {inspection.inspection_date}
            {isLocked && <span className="ml-2 font-medium" style={{ color: '#00A2AF' }}>🔒 Locked — read only</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {saveMsg && <span className="text-xs" style={{ color: '#00A2AF' }}>{saveMsg}</span>}
          {!isLocked && (
            <button onClick={handleSave} disabled={saving} className="btn-secondary flex items-center gap-1.5 text-xs">
              <Save size={13} /> {saving ? 'Saving…' : 'Save'}
            </button>
          )}
          {inspection.pdf_url && (
            <a href={inspection.pdf_url} target="_blank" rel="noreferrer"
              className="btn-primary flex items-center gap-1.5 text-xs">
              <FileCheck size={13} /> Download PDF
            </a>
          )}
        </div>
      </div>

      {/* Move-out info banner — shows linked move-in details */}
      {isMoveOut && moveInInspection && (
        <div
          className="px-7 py-2.5 flex items-center gap-3 text-xs flex-shrink-0"
          style={{ background: '#e0f5f6', borderBottom: '1px solid rgba(0,162,175,0.2)' }}
        >
          <Info size={13} style={{ color: '#00A2AF', flexShrink: 0 }} />
          <span style={{ color: '#1B5B5F' }}>
            Move-in data loaded from: <strong>{moveInInspection.inspection_date}</strong>
            {' '}· Tenant: <strong>{moveInInspection.tenant_name}</strong>
            {' '}· Move-in conditions shown in grey for comparison
          </span>
        </div>
      )}

      {/* Tabs */}
      <div style={{ background: '#FCFCFD', borderBottom: '1px solid rgba(18,60,63,0.08)' }} className="px-7 flex-shrink-0">
        <div className="flex">
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className="px-4 py-3 text-sm transition-colors"
              style={{
                borderBottom: activeTab === tab.id ? '2px solid #123C3F' : '2px solid transparent',
                color: activeTab === tab.id ? '#123C3F' : '#4d7073',
                fontWeight: activeTab === tab.id ? 500 : 400,
                background: 'transparent',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-7">

        {/* ── FORM TAB ─────────────────────────────────────────────────── */}
        {activeTab === 'form' && (
          <div className="space-y-3 max-w-5xl">
            {/* Legend */}
            <div
              className="flex flex-wrap gap-3 text-xs px-4 py-3 rounded-xl"
              style={{ background: '#FCFCFD', border: '1px solid rgba(18,60,63,0.1)' }}
            >
              {CODES.map(({ code, label }) => (
                <span key={code} className="flex items-center gap-1.5" style={{ color: '#4d7073' }}>
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold border ${CODE_COLORS[code] ?? 'border-gray-200 text-gray-500'}`}
                  >
                    {label}
                  </span>
                  {code.replace('_', ' ').replace(/^\w/, c => c.toUpperCase())}
                </span>
              ))}
              {isMoveOut && moveInResponses && (
                <span className="ml-auto flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full"
                  style={{ background: '#f0f9f9', color: '#1B5B5F', border: '1px solid rgba(0,162,175,0.2)' }}>
                  <Info size={10} /> Grey rows = move-in condition for comparison
                </span>
              )}
            </div>

            {/* ── Tenancy Details card (editable inline) ── */}
            <TenancyDetailsSection inspection={inspection} isLocked={isLocked} isMoveOut={isMoveOut} />

            {sections.map((section: any) => {
              const isCollapsed = collapsedSections.has(section.id)
              return (
                <div
                  key={section.id}
                  className="rounded-xl overflow-hidden"
                  style={{ background: '#FCFCFD', border: '1px solid rgba(18,60,63,0.1)' }}
                >
                  {/* Section header — left side toggles collapse, right side has actions */}
                  <div
                    className="flex items-center justify-between px-5 py-3 cursor-pointer select-none"
                    style={{ background: '#f4f6f6' }}
                    onClick={() => toggleSection(section.id)}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm" style={{ color: '#123C3F' }}>{section.name}</span>
                      <span
                        className="text-xs px-2 py-0.5 rounded-full"
                        style={{ background: '#fff', border: '1px solid rgba(18,60,63,0.1)', color: '#4d7073' }}
                      >
                        {section.items?.length} items
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {/* OK All — stop propagation so it doesn't toggle the section */}
                      {!isLocked && (
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); okAllSection(section.items ?? []) }}
                          className="text-xs px-2.5 py-1 rounded-md font-medium transition-colors"
                          style={{
                            background: 'rgba(0,162,175,0.1)',
                            color: '#1B5B5F',
                            border: '1px solid rgba(0,162,175,0.25)',
                          }}
                          title="Mark all items in this section as Satisfactory (OK)"
                        >
                          ✓ OK All
                        </button>
                      )}
                      {isCollapsed
                        ? <ChevronDown size={15} style={{ color: '#4d7073' }} />
                        : <ChevronUp size={15} style={{ color: '#4d7073' }} />
                      }
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div>
                      {/* ── Move-In: traditional column-header grid ──────── */}
                      {!isMoveOut && (
                        <div
                          className="grid px-5 py-2 text-[10px] font-medium uppercase tracking-wide"
                          style={{
                            gridTemplateColumns: '180px 1fr 160px',
                            gap: 10,
                            background: '#f9fafa',
                            borderBottom: '1px solid rgba(18,60,63,0.06)',
                            color: '#4d7073',
                          }}
                        >
                          <span>Item</span>
                          <span>Comments</span>
                          <span>Move-In Code</span>
                        </div>
                      )}

                      {section.items?.map((item: any) => {
                        const resp      = responses[item.id] ?? {}
                        const miResp    = moveInResponses?.[item.id]
                        const miCode    = miResp?.move_in_code
                        const miComment = miResp?.move_in_comment ?? ''
                        const miLabel   = CODES.find(c => c.code === miCode)?.label ?? ''

                        // ── Move-Out: split card (Move-In left | Move-Out right) ──
                        if (isMoveOut) {
                          return (
                            <div
                              key={item.id}
                              className="overflow-hidden"
                              style={{ borderBottom: '1px solid rgba(18,60,63,0.07)' }}
                            >
                              {/* Item name header bar */}
                              <div
                                className="px-5 py-2 text-sm font-medium"
                                style={{
                                  color: '#123C3F',
                                  background: '#f9fafa',
                                  borderBottom: '1px solid rgba(18,60,63,0.05)',
                                }}
                              >
                                {item.name}
                              </div>

                              {/* Left | Right panels */}
                              <div className="grid grid-cols-2">

                                {/* ── LEFT: Move-In snapshot (read-only) ── */}
                                <div
                                  className="px-5 py-3"
                                  style={{
                                    background: '#f0f9f9',
                                    borderRight: '2px solid rgba(0,162,175,0.18)',
                                  }}
                                >
                                  <div
                                    className="text-[9px] font-semibold uppercase tracking-widest mb-2.5"
                                    style={{ color: '#1B5B5F' }}
                                  >
                                    Move-In
                                  </div>
                                  <p
                                    className="text-xs mb-3 leading-relaxed"
                                    style={{
                                      color: miComment ? '#4d7073' : '#adc8c8',
                                      fontStyle: miComment ? 'normal' : 'italic',
                                      minHeight: 18,
                                    }}
                                  >
                                    {miComment || 'No comment'}
                                  </p>
                                  {miCode ? (
                                    <span
                                      className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[11px] font-bold ${CODE_COLORS[miCode]}`}
                                    >
                                      {miLabel}
                                    </span>
                                  ) : (
                                    <span className="text-xs" style={{ color: '#adc8c8' }}>Not graded</span>
                                  )}
                                </div>

                                {/* ── RIGHT: Move-Out entry (editable) ── */}
                                <div className="px-5 py-3" style={{ background: '#fff' }}>
                                  <div
                                    className="text-[9px] font-semibold uppercase tracking-widest mb-2.5"
                                    style={{ color: '#123C3F' }}
                                  >
                                    Move-Out
                                  </div>
                                  <textarea
                                    value={resp.move_out_comment ?? ''}
                                    onChange={e => updateResponse(item.id, 'move_out_comment', e.target.value)}
                                    disabled={isLocked}
                                    className="input text-xs resize-none py-1.5 mb-2.5 w-full disabled:bg-gray-50 disabled:text-gray-400"
                                    style={{ height: 36 }}
                                    placeholder="Add comment…"
                                  />
                                  <div className="flex flex-wrap gap-1.5">
                                    {CODES.map(({ code, label }) => (
                                      <button
                                        key={code}
                                        type="button"
                                        disabled={isLocked}
                                        onClick={() => updateResponse(item.id, 'move_out_code', code)}
                                        className={`w-7 h-7 rounded-full text-[10px] font-bold border transition-all ${
                                          resp.move_out_code === code
                                            ? CODE_COLORS[code]
                                            : 'border-gray-200 text-gray-400 hover:border-gray-400'
                                        } ${isLocked ? 'cursor-default' : ''}`}
                                        title={code}
                                      >
                                        {label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </div>
                          )
                        }

                        // ── Move-In: existing compact grid row ────────────────
                        return (
                          <div key={item.id}>
                            <div
                              className="grid px-5 py-2.5 items-start"
                              style={{
                                gridTemplateColumns: '180px 1fr 160px',
                                gap: 10,
                                borderBottom: '1px solid rgba(18,60,63,0.04)',
                              }}
                            >
                              <span className="text-sm pt-1" style={{ color: '#1B1B1B' }}>
                                {item.name}
                              </span>
                              <textarea
                                value={resp.move_in_comment ?? ''}
                                onChange={e => updateResponse(item.id, 'move_in_comment', e.target.value)}
                                disabled={isLocked}
                                className="input text-xs resize-none h-8 py-1.5 disabled:bg-gray-50 disabled:text-gray-400"
                                placeholder="Add comment…"
                              />
                              <div className="flex flex-wrap gap-1">
                                {CODES.map(({ code, label }) => (
                                  <button
                                    key={code}
                                    type="button"
                                    disabled={isLocked}
                                    onClick={() => updateResponse(item.id, 'move_in_code', code)}
                                    className={`w-6 h-6 rounded-full text-[10px] font-bold border transition-all ${
                                      resp.move_in_code === code
                                        ? CODE_COLORS[code]
                                        : 'border-gray-200 text-gray-400 hover:border-gray-400'
                                    } ${isLocked ? 'cursor-default' : ''}`}
                                    title={code}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )
                      })}

                      {/* ── Section initials row ─────────────────────────── */}
                      {isMoveOut ? (
                        // Move-out: mirror the two-column item layout (Move-In left | Move-Out right)
                        <div
                          className="grid grid-cols-2"
                          style={{ borderTop: '1px solid rgba(18,60,63,0.06)' }}
                        >
                          {/* Left — Move-In initials (read-only reference) */}
                          <div
                            className="flex items-center gap-2 px-5 py-2.5"
                            style={{
                              background: '#f0f9f9',
                              borderRight: '2px solid rgba(0,162,175,0.18)',
                            }}
                          >
                            <span className="text-[10px] font-medium uppercase tracking-wide" style={{ color: '#1B5B5F' }}>
                              Move-In Initials:
                            </span>
                            <span className="text-xs font-mono px-2 py-0.5 rounded" style={{ background: '#e0f5f6', color: '#1B5B5F', minWidth: 28, textAlign: 'center' }}>
                              {moveInSectionInitials[section.id]?.landlord || '—'}
                            </span>
                            <span className="text-[10px]" style={{ color: '#7a9ea0' }}>PM</span>
                            <span className="text-xs font-mono px-2 py-0.5 rounded" style={{ background: '#e0f5f6', color: '#1B5B5F', minWidth: 28, textAlign: 'center' }}>
                              {moveInSectionInitials[section.id]?.tenant || '—'}
                            </span>
                            <span className="text-[10px]" style={{ color: '#7a9ea0' }}>Tenant</span>
                          </div>

                          {/* Right — Move-Out initials (editable) */}
                          <div
                            className="flex items-center gap-2 px-5 py-2.5"
                            style={{ background: '#fff' }}
                          >
                            <span className="text-[10px] font-medium uppercase tracking-wide" style={{ color: '#4d7073' }}>
                              Move-Out Initials:
                            </span>
                            <input
                              type="text"
                              maxLength={4}
                              disabled={isLocked}
                              placeholder="PM"
                              value={sectionInitials[section.id]?.landlord ?? ''}
                              onChange={e => handleInitialsChange(section.id, 'landlord', e.target.value)}
                              onBlur={() => saveInitials(section.id)}
                              className="input text-center font-mono font-medium disabled:bg-gray-50"
                              style={{ width: 52, fontSize: 13 }}
                            />
                            <span className="text-[10px]" style={{ color: '#4d7073' }}>PM</span>
                            <input
                              type="text"
                              maxLength={4}
                              disabled={isLocked}
                              placeholder="Tenant"
                              value={sectionInitials[section.id]?.tenant ?? ''}
                              onChange={e => handleInitialsChange(section.id, 'tenant', e.target.value)}
                              onBlur={() => saveInitials(section.id)}
                              className="input text-center font-mono font-medium disabled:bg-gray-50"
                              style={{ width: 52, fontSize: 13 }}
                            />
                            <span className="text-[10px]" style={{ color: '#4d7073' }}>Tenant</span>
                          </div>
                        </div>
                      ) : (
                        // Move-in: grid row aligned under Comment + Code columns
                        <div
                          className="grid px-5 items-center"
                          style={{
                            gridTemplateColumns: '180px 1fr 160px',
                            gap: 10,
                            background: '#f4f6f6',
                            borderTop: '1px solid rgba(18,60,63,0.06)',
                            minHeight: 40,
                          }}
                        >
                          {/* Empty cell — aligns with Item column */}
                          <span className="text-[10px] font-medium uppercase tracking-wide" style={{ color: '#4d7073' }}>
                            Initials
                          </span>
                          {/* Comment column — PM initials */}
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              maxLength={4}
                              disabled={isLocked}
                              placeholder="PM"
                              value={sectionInitials[section.id]?.landlord ?? ''}
                              onChange={e => handleInitialsChange(section.id, 'landlord', e.target.value)}
                              onBlur={() => saveInitials(section.id)}
                              className="input text-center font-mono font-medium disabled:bg-gray-50"
                              style={{ width: 52, fontSize: 13 }}
                            />
                            <span className="text-[10px]" style={{ color: '#4d7073' }}>PM</span>
                            <input
                              type="text"
                              maxLength={4}
                              disabled={isLocked}
                              placeholder="Tenant"
                              value={sectionInitials[section.id]?.tenant ?? ''}
                              onChange={e => handleInitialsChange(section.id, 'tenant', e.target.value)}
                              onBlur={() => saveInitials(section.id)}
                              className="input text-center font-mono font-medium disabled:bg-gray-50"
                              style={{ width: 52, fontSize: 13 }}
                            />
                            <span className="text-[10px]" style={{ color: '#4d7073' }}>Tenant</span>
                          </div>
                          {/* Code column — empty, initials don't need a separate code-area cell */}
                          <div />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}

            <KeysSection inspection={inspection} isLocked={isLocked} moveInInspection={moveInInspection} />
            <SmokeAlarmSection inspection={inspection} isLocked={isLocked} moveInInspection={moveInInspection} />

            {/* ── Initial All Completed Sections ──────────────────────── */}
            {!isLocked && (() => {
              const codeField = isMoveOut ? 'move_out_code' : 'move_in_code'
              const completedCount = sections.filter((s: any) =>
                s.items?.some((item: any) => responses[item.id]?.[codeField])
              ).length
              return (
                <div className="card">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                      <div className="section-title mb-1">Apply Initials to Completed Sections</div>
                      <p className="text-xs" style={{ color: '#4d7073' }}>
                        Signs off every section where at least one item has been graded.
                        {completedCount > 0
                          ? <span className="ml-1 font-medium" style={{ color: '#1B5B5F' }}>
                              {completedCount} section{completedCount !== 1 ? 's' : ''} ready.
                            </span>
                          : <span className="ml-1">Grade items first using the sections above.</span>
                        }
                      </p>
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-medium" style={{ color: '#4d7073' }}>PM</label>
                        <input
                          type="text" maxLength={4}
                          className="input text-center font-mono font-medium"
                          style={{ width: 64 }}
                          placeholder="___"
                          value={bulkPMInitials}
                          onChange={e => setBulkPMInitials(e.target.value.toUpperCase().slice(0, 4))}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-medium" style={{ color: '#4d7073' }}>Tenant</label>
                        <input
                          type="text" maxLength={4}
                          className="input text-center font-mono font-medium"
                          style={{ width: 64 }}
                          placeholder="___"
                          value={bulkTenantInitials}
                          onChange={e => setBulkTenantInitials(e.target.value.toUpperCase().slice(0, 4))}
                        />
                      </div>
                      <button
                        onClick={handleInitialAllCompleted}
                        disabled={(!bulkPMInitials && !bulkTenantInitials) || completedCount === 0}
                        className="btn-teal text-xs px-4 disabled:opacity-40"
                      >
                        Initial {completedCount > 0 ? `${completedCount} ` : ''}Completed Section{completedCount !== 1 ? 's' : ''}
                      </button>
                      {initialAllMsg && (
                        <span className="text-xs font-medium" style={{ color: '#00A2AF' }}>
                          {initialAllMsg}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })()}
          </div>
        )}

        {/* ── DEPOSIT TAB ──────────────────────────────────────────────── */}
        {activeTab === 'deposit' && (
          <DepositCalculator
            inspectionId={inspection.id}
            initialDeposit={deposit}
            moveInDeposit={moveInDeposit}
            isLocked={isLocked}
            tenantName={inspection.tenant_name}
            isMoveOut={isMoveOut}
          />
        )}

        {/* ── SIGNATURES TAB ───────────────────────────────────────────── */}
        {activeTab === 'signatures' && (
          <SignaturePad
            inspection={inspection}
            isLocked={isLocked}
            onComplete={() => router.refresh()}
          />
        )}

        {/* ── AUDIT LOG TAB ────────────────────────────────────────────── */}
        {activeTab === 'audit' && (
          <AuditLogView logs={auditLogs} />
        )}
      </div>

      {/* Floating condition code legend — visible on Inspection Rooms tab */}
      {activeTab === 'form' && <ConditionLegendFAB />}
    </div>
  )
}

// ── Tenancy Details Section (inline edit on inspection page) ───────────────
function TenancyDetailsSection({ inspection, isLocked, isMoveOut }: any) {
  const supabase = createClient()
  const [fields, setFields] = useState({
    tenant_name:               inspection.tenant_name               ?? '',
    tenant_email:              inspection.tenant_email              ?? '',
    tenant_phone_home:         inspection.tenant_phone_home         ?? '',
    tenant_phone_cell:         inspection.tenant_phone_cell         ?? '',
    tenant_agent_name:         inspection.tenant_agent_name         ?? '',
    possession_date:           inspection.possession_date           ?? '',
    end_of_tenancy_date:       inspection.end_of_tenancy_date       ?? '',
    move_out_date:             inspection.move_out_date             ?? '',
    property_manager_name:     inspection.property_manager_name     ?? '',
    resident_manager_name:     inspection.resident_manager_name     ?? '',
    move_in_inspecting_agent:  inspection.move_in_inspecting_agent  ?? '',
    move_out_inspecting_agent: inspection.move_out_inspecting_agent ?? '',
    repairs_at_start:          inspection.repairs_at_start          ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [expanded, setExpanded] = useState(false)

  const up = (k: string, v: string) => setFields(f => ({ ...f, [k]: v }))

  const save = async () => {
    setSaving(true)
    await supabase.from('inspections').update(fields).eq('id', inspection.id)
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="rounded-xl overflow-hidden" style={{ background: '#FCFCFD', border: '1px solid rgba(18,60,63,0.1)' }}>
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full flex items-center justify-between px-5 py-3.5 text-left transition-colors"
        style={{ background: '#f4f6f6' }}
      >
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm" style={{ color: '#123C3F' }}>Tenancy Details (Part I)</span>
          <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: '#fff', border: '1px solid rgba(18,60,63,0.1)', color: '#4d7073' }}>
            Tenant info, agents, dates
          </span>
        </div>
        {expanded
          ? <ChevronUp size={15} style={{ color: '#4d7073' }} />
          : <ChevronDown size={15} style={{ color: '#4d7073' }} />
        }
      </button>

      {expanded && (
        <div className="p-5 space-y-4">
          {/* Tenant */}
          <div>
            <div className="section-title">Tenant</div>
            <div className="grid grid-cols-2 gap-4 mb-3">
              <div>
                <label className="label">Tenant Full Name(s)</label>
                <input type="text" className="input" disabled={isLocked}
                  value={fields.tenant_name} onChange={e => up('tenant_name', e.target.value)} />
              </div>
              <div>
                <label className="label">Tenant Email</label>
                <input type="email" className="input" disabled={isLocked}
                  value={fields.tenant_email} onChange={e => up('tenant_email', e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 mb-3">
              <div>
                <label className="label">Phone (Home)</label>
                <input type="tel" className="input" disabled={isLocked}
                  placeholder="604-555-0100"
                  value={fields.tenant_phone_home} onChange={e => up('tenant_phone_home', e.target.value)} />
              </div>
              <div>
                <label className="label">Phone (Cell)</label>
                <input type="tel" className="input" disabled={isLocked}
                  placeholder="604-555-0101"
                  value={fields.tenant_phone_cell} onChange={e => up('tenant_phone_cell', e.target.value)} />
              </div>
            </div>
          </div>

          {/* Move-In block */}
          <div className="p-3 rounded-lg" style={{ background: '#f0f9f9', border: '1px solid rgba(0,162,175,0.15)' }}>
            <div className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: '#1B5B5F' }}>
              Move-In
            </div>
            <div className="grid grid-cols-2 gap-4 mb-3">
              <div>
                <label className="label">Legal Name of Tenant's Agent (if applicable)</label>
                <input type="text" className="input" disabled={isLocked} placeholder="Optional"
                  value={fields.tenant_agent_name} onChange={e => up('tenant_agent_name', e.target.value)} />
              </div>
              <div>
                <label className="label">Possession Date</label>
                <input type="date" className="input" disabled={isLocked}
                  value={fields.possession_date} onChange={e => up('possession_date', e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 mb-3">
              <div>
                <label className="label">Inspecting Agent's Name</label>
                <input type="text" className="input" disabled={isLocked}
                  value={fields.move_in_inspecting_agent}
                  onChange={e => up('move_in_inspecting_agent', e.target.value)}
                  placeholder="Name of person who conducted move-in inspection" />
              </div>
            </div>
            <div>
              <label className="label">Repairs to be Completed at Start of Tenancy</label>
              <textarea
                className="input text-xs resize-none"
                rows={2}
                disabled={isLocked}
                placeholder="List any repairs the landlord agrees to complete…"
                value={fields.repairs_at_start}
                onChange={e => up('repairs_at_start', e.target.value)}
              />
            </div>
          </div>

          {/* Move-Out block */}
          <div className="p-3 rounded-lg" style={{ background: '#fef9ee', border: '1px solid rgba(186,117,23,0.15)' }}>
            <div className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: '#854f0b' }}>
              Move-Out
            </div>
            <div className="grid grid-cols-2 gap-4 mb-3">
              <div>
                <label className="label">Legal Name of Tenant's Agent (if applicable)</label>
                <input type="text" className="input" disabled={isLocked || !isMoveOut} placeholder="Optional"
                  value={isMoveOut ? fields.tenant_agent_name : ''} 
                  onChange={e => isMoveOut && up('tenant_agent_name', e.target.value)} />
              </div>
              <div>
                <label className="label">Move-Out Date</label>
                <input type="date" className="input" disabled={isLocked || !isMoveOut}
                  value={fields.move_out_date}
                  onChange={e => up('move_out_date', e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="label">Inspecting Agent's Name</label>
                <input type="text" className="input" disabled={isLocked || !isMoveOut}
                  value={fields.move_out_inspecting_agent}
                  onChange={e => up('move_out_inspecting_agent', e.target.value)}
                  placeholder={isMoveOut ? 'Name of person conducting move-out inspection' : 'Completed at move-out'} />
              </div>
              <div>
                <label className="label">End of Tenancy Date</label>
                <input type="date" className="input" disabled={isLocked || !isMoveOut}
                  value={fields.end_of_tenancy_date}
                  onChange={e => up('end_of_tenancy_date', e.target.value)} />
              </div>
            </div>
          </div>

          {/* Property Manager */}
          <div>
            <div className="section-title">Landlord / Property Manager</div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="label">Property Manager</label>
                <input type="text" className="input" disabled={isLocked}
                  value={fields.property_manager_name}
                  onChange={e => up('property_manager_name', e.target.value)} />
              </div>
              <div>
                <label className="label">Resident / Building Manager</label>
                <input type="text" className="input" disabled={isLocked}
                  value={fields.resident_manager_name}
                  onChange={e => up('resident_manager_name', e.target.value)} />
              </div>
            </div>
          </div>

          {!isLocked && (
            <div className="flex justify-end">
              <button
                onClick={save}
                disabled={saving}
                className="btn-teal text-xs px-4 py-2 disabled:opacity-50"
              >
                {saving ? 'Saving…' : saved ? 'Saved!' : 'Save Tenancy Details'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Keys Section ────────────────────────────────────────────────────────────
function KeysSection({ inspection, isLocked, moveInInspection }: any) {
  const supabase = createClient()
  const isMoveOut = inspection.type === 'move_out'

  // On move-out: "given" counts and identifiers come from the linked move-in inspection.
  // On move-in: use the current inspection (normal flow).
  const miSrc = isMoveOut && moveInInspection ? moveInInspection : inspection

  const [keys, setKeys] = useState({
    // ── Given (move-in) ── pre-fill from move-in inspection on move-out
    suite_keys_given:        miSrc.suite_keys_given        ?? 0,
    building_keys_given:     miSrc.building_keys_given     ?? 0,
    mailbox_keys_given:      miSrc.mailbox_keys_given      ?? 0,
    bike_room_given:         miSrc.bike_room_given         ?? 0,
    // ── Returned (move-out) ── always from the current inspection
    suite_keys_returned:     inspection.suite_keys_returned     ?? 0,
    building_keys_returned:  inspection.building_keys_returned  ?? 0,
    mailbox_keys_returned:   inspection.mailbox_keys_returned   ?? 0,
    bike_room_returned:      inspection.bike_room_returned      ?? 0,
    // ── Identifiers ── use current if already saved, otherwise fall back to move-in
    fob1_code:               inspection.fob1_code    || miSrc.fob1_code    || '',
    fob2_code:               inspection.fob2_code    || miSrc.fob2_code    || '',
    fob3_code:               inspection.fob3_code    || miSrc.fob3_code    || '',
    parking_stall:           inspection.parking_stall  || miSrc.parking_stall  || '',
    parking_decal:           inspection.parking_decal  || miSrc.parking_decal  || '',
    locker_number:           inspection.locker_number  || miSrc.locker_number  || '',
    keys_missing_at_moveout: inspection.keys_missing_at_moveout ?? false,
  })

  const save = async () => {
    await supabase.from('inspections').update(keys).eq('id', inspection.id)
  }

  const KEY_ROWS = [
    { label: 'Suite Keys',     given: 'suite_keys_given',    ret: 'suite_keys_returned'    },
    { label: 'Building Keys',  given: 'building_keys_given', ret: 'building_keys_returned' },
    { label: 'Mailbox Keys',   given: 'mailbox_keys_given',  ret: 'mailbox_keys_returned'  },
    { label: 'Bike Room Keys', given: 'bike_room_given',     ret: 'bike_room_returned'     },
  ]

  return (
    <div className="card">
      <div className="section-title">Keys &amp; Controls</div>

      {/* Keys table — three columns: label | Given (move-in) | Returned (move-out) */}
      <div className="mb-5 rounded-xl overflow-hidden" style={{ border: '1px solid rgba(18,60,63,0.12)' }}>

        {/* Header row */}
        <div className="grid grid-cols-3">
          <div className="px-4 py-2 text-[10px] font-semibold uppercase tracking-wide"
            style={{ background: '#f4f6f6', color: '#4d7073', borderBottom: '1px solid rgba(18,60,63,0.08)' }} />
          <div className="px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-center"
            style={{ background: '#e8f7f7', color: '#1B5B5F', borderBottom: '1px solid rgba(18,60,63,0.08)', borderLeft: '1px solid rgba(18,60,63,0.08)' }}>
            Given (Move-In)
          </div>
          <div className="px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-center"
            style={{
              background: isMoveOut ? '#fef9ee' : '#f6f8f8',
              color: isMoveOut ? '#854f0b' : '#b4c8c8',
              borderBottom: '1px solid rgba(18,60,63,0.08)',
              borderLeft: '1px solid rgba(18,60,63,0.08)',
            }}>
            {isMoveOut ? 'Returned (Move-Out)' : 'Returned (filled at move-out)'}
          </div>
        </div>

        {/* Data rows */}
        {KEY_ROWS.map(({ label, given, ret }, idx) => (
          <div key={given} className="grid grid-cols-3"
            style={{ background: idx % 2 === 0 ? '#fff' : '#fafbfb' }}>

            {/* Label */}
            <div className="px-4 py-2.5 text-sm flex items-center"
              style={{ color: '#123C3F', borderBottom: '1px solid rgba(18,60,63,0.05)' }}>
              {label}
            </div>

            {/* Given input — read-only on move-out (historical move-in data) */}
            <div className="px-3 py-2 flex items-center justify-center"
              style={{
                borderBottom: '1px solid rgba(18,60,63,0.05)',
                borderLeft: '1px solid rgba(18,60,63,0.06)',
                background: isMoveOut ? '#f0f9f9' : undefined,
              }}>
              <input
                type="number" min="0"
                className="input text-center"
                style={{ width: 72 }}
                disabled={isLocked || isMoveOut}
                value={(keys as any)[given]}
                onChange={e => setKeys(k => ({ ...k, [given]: +e.target.value }))}
                onBlur={save}
              />
            </div>

            {/* Returned — greyed out with placeholder text on move-in */}
            <div className="px-3 py-2 flex items-center justify-center"
              style={{
                borderBottom: '1px solid rgba(18,60,63,0.05)',
                borderLeft: '1px solid rgba(18,60,63,0.06)',
                background: !isMoveOut ? 'rgba(238,245,245,0.7)' : undefined,
              }}>
              {isMoveOut ? (
                <input
                  type="number" min="0"
                  className="input text-center"
                  style={{ width: 72 }}
                  disabled={isLocked}
                  value={(keys as any)[ret]}
                  onChange={e => setKeys(k => ({ ...k, [ret]: +e.target.value }))}
                  onBlur={save}
                />
              ) : (
                <span className="text-xs select-none" style={{ color: '#b4c8c8' }}>— —</span>
              )}
            </div>
          </div>
        ))}
      </div>
      {/* FOBs */}
      <div className="grid grid-cols-3 gap-4 mb-3">
        <div><label className="label">FOB #1 Code</label>
          <input type="text" className="input" disabled={isLocked} value={keys.fob1_code}
            onChange={e => setKeys(k => ({ ...k, fob1_code: e.target.value }))} onBlur={save} /></div>
        <div><label className="label">FOB #2 Code</label>
          <input type="text" className="input" disabled={isLocked} value={keys.fob2_code}
            onChange={e => setKeys(k => ({ ...k, fob2_code: e.target.value }))} onBlur={save} /></div>
        <div><label className="label">FOB #3 Code</label>
          <input type="text" className="input" disabled={isLocked} value={keys.fob3_code}
            onChange={e => setKeys(k => ({ ...k, fob3_code: e.target.value }))} onBlur={save} /></div>
      </div>
      {/* Parking / Locker */}
      <div className="grid grid-cols-3 gap-4">
        <div><label className="label">Parking Stall #</label>
          <input type="text" className="input" disabled={isLocked} value={keys.parking_stall}
            onChange={e => setKeys(k => ({ ...k, parking_stall: e.target.value }))} onBlur={save} /></div>
        <div><label className="label">Parking Decal #</label>
          <input type="text" className="input" disabled={isLocked} value={keys.parking_decal}
            onChange={e => setKeys(k => ({ ...k, parking_decal: e.target.value }))} onBlur={save} /></div>
        <div><label className="label">Locker #</label>
          <input type="text" className="input" disabled={isLocked} value={keys.locker_number}
            onChange={e => setKeys(k => ({ ...k, locker_number: e.target.value }))} onBlur={save} /></div>
      </div>
      {isMoveOut && (
        <div className="mt-4">
          <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: '#123C3F' }}>
            <input type="checkbox" disabled={isLocked} checked={keys.keys_missing_at_moveout}
              onChange={e => { setKeys(k => ({ ...k, keys_missing_at_moveout: e.target.checked })); save() }} />
            Keys missing at move-out
          </label>
        </div>
      )}
    </div>
  )
}

// ── Smoke Alarm Section ─────────────────────────────────────────────────────
function SmokeAlarmSection({ inspection, isLocked, moveInInspection }: any) {
  const supabase = createClient()
  const isMoveOut = inspection.type === 'move_out'

  // On move-out: pre-fill move-in alarm status and comment from linked move-in inspection
  const miSrc = isMoveOut && moveInInspection ? moveInInspection : inspection

  const [alarms, setAlarms] = useState({
    // Pre-fill move-in status from the move-in inspection record
    smoke_alarm_move_in:  miSrc.smoke_alarm_move_in  ?? 'functioning',
    smoke_alarm_move_out: inspection.smoke_alarm_move_out ?? 'functioning',
    // Pre-fill comment from move-in if current inspection has none
    smoke_alarm_comment:  inspection.smoke_alarm_comment || miSrc.smoke_alarm_comment || '',
  })

  const save = async (updated: typeof alarms) => {
    await supabase.from('inspections').update(updated).eq('id', inspection.id)
  }

  // Only show the phases relevant to this inspection type
  const phases = isMoveOut
    ? (['move_in', 'move_out'] as const)
    : (['move_in'] as const)

  return (
    <div className="card">
      <div className="section-title">Smoke Alarms</div>
      <div className="grid grid-cols-2 gap-4 mb-3">
        {phases.map(phase => {
          const isMoveInPhase = phase === 'move_in'
          // On move-out, the move-in status is historical — show it read-only
          const readOnly = isMoveOut && isMoveInPhase
          return (
            <div key={phase}>
              <label className="label">
                {isMoveInPhase ? 'Move-In' : 'Move-Out'} — Tested
                {readOnly && (
                  <span className="ml-1.5 text-[10px] font-normal normal-case" style={{ color: '#7a9ea0' }}>
                    (from move-in)
                  </span>
                )}
              </label>
              <select
                className="input"
                disabled={isLocked || readOnly}
                value={(alarms as any)[`smoke_alarm_${phase}`]}
                onChange={e => {
                  const updated = { ...alarms, [`smoke_alarm_${phase}`]: e.target.value }
                  setAlarms(updated); save(updated)
                }}
                style={readOnly ? { background: '#f0f9f9', color: '#4d7073' } : undefined}
              >
                <option value="functioning">Functioning</option>
                <option value="not_functioning">Not Functioning</option>
              </select>
            </div>
          )
        })}
      </div>
      <div>
        <label className="label">Smoke Alarm Comment</label>
        <input
          type="text"
          className="input"
          disabled={isLocked}
          placeholder="e.g. Battery replaced, alarm tested successfully"
          value={alarms.smoke_alarm_comment}
          onChange={e => setAlarms(a => ({ ...a, smoke_alarm_comment: e.target.value }))}
          onBlur={() => save(alarms)}
        />
      </div>
    </div>
  )
}

// ── Condition Code Legend FAB ─────────────────────────────────────────────────
const CODE_FULL_LABELS: { code: string; label: string; full: string }[] = [
  { code: 'satisfactory', label: 'OK', full: 'Satisfactory' },
  { code: 'cleaning',     label: 'C',  full: 'Needs Cleaning' },
  { code: 'damaged',      label: 'D',  full: 'Damaged' },
  { code: 'painting',     label: 'P',  full: 'Needs Painting' },
  { code: 'missing',      label: 'M',  full: 'Missing' },
  { code: 'wear_tear',    label: 'W',  full: 'Normal Wear & Tear' },
  { code: 'stained',      label: 'S',  full: 'Stained' },
]

function ConditionLegendFAB() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // Close when clicking outside
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <div ref={ref} className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2">
      {/* Expanded legend card */}
      {open && (
        <div
          className="rounded-2xl shadow-2xl overflow-hidden"
          style={{
            background: '#FCFCFD',
            border: '1px solid rgba(18,60,63,0.14)',
            width: 220,
          }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between px-4 py-2.5"
            style={{ background: '#123C3F' }}
          >
            <span className="text-xs font-semibold tracking-wide" style={{ color: '#C8A96E' }}>
              CONDITION CODES
            </span>
            <button
              onClick={() => setOpen(false)}
              className="rounded-full p-0.5 transition-opacity hover:opacity-70"
              style={{ color: '#C8A96E' }}
              aria-label="Close legend"
            >
              <X size={13} />
            </button>
          </div>

          {/* Code rows */}
          <div className="py-2">
            {CODE_FULL_LABELS.map(({ code, label, full }) => (
              <div
                key={code}
                className="flex items-center gap-3 px-4 py-1.5"
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border flex-shrink-0 ${CODE_COLORS[code] ?? 'border-gray-200 text-gray-500'}`}
                >
                  {label}
                </span>
                <span className="text-xs" style={{ color: '#2c5a5d' }}>{full}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FAB trigger button */}
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 px-4 py-2.5 rounded-full shadow-lg transition-all hover:shadow-xl active:scale-95"
        style={{
          background: open ? '#0f2e30' : '#123C3F',
          color: '#C8A96E',
          border: '1px solid rgba(200,169,110,0.3)',
        }}
        aria-label="Toggle condition code legend"
      >
        <HelpCircle size={15} />
        <span className="text-xs font-semibold tracking-wide">Codes</span>
      </button>
    </div>
  )
}
