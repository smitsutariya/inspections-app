'use client'
import { useRef, useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import { CheckCircle, Mail, Lock } from 'lucide-react'
import { usePDFGeneration } from '@/hooks/usePDFGeneration'

export default function SignaturePad({ inspection, isLocked, onComplete }: any) {
  const supabase = createClient()
  const router = useRouter()
  const tenantCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const landlordCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const [tenantSigned, setTenantSigned] = useState(!!inspection.tenant_signed_at)
  const [landlordSigned, setLandlordSigned] = useState(!!inspection.landlord_signed_at)
  const [tenantAgrees, setTenantAgrees] = useState(inspection.tenant_agrees ?? true)
  const [tenantDisagreement, setTenantDisagreement] = useState(inspection.tenant_disagreement_reason ?? '')
  const [forwarding, setForwarding] = useState({
    apt:      inspection.tenant_forwarding_apt      ?? '',
    street:   inspection.tenant_forwarding_street   ?? '',
    city:     inspection.tenant_forwarding_city     ?? '',
    province: inspection.tenant_forwarding_province ?? 'BC',
    postal:   inspection.tenant_forwarding_postal   ?? '',
  })
  const [carpetReceipt, setCarpetReceipt] = useState(inspection.move_out_carpet_receipt ?? false)
  const [possessionsRemoved, setPossessionsRemoved] = useState(inspection.move_out_possessions_removed ?? false)
  const [emailMode, setEmailMode] = useState(false)
  const [tenantEmail, setTenantEmail] = useState(inspection.tenant_email ?? '')
  const [locking, setLocking] = useState(false)
  const [linkSent, setLinkSent] = useState(false)
  const [tenantSignError, setTenantSignError] = useState<string | null>(null)
  const [landlordSignError, setLandlordSignError] = useState<string | null>(null)

  // ── PM signing link state ──────────────────────────────────────────
  const [pmEmailMode, setPmEmailMode] = useState(false)
  const [pmManagers, setPmManagers] = useState<{ name: string; email: string; title: string }[]>([])
  const [selectedPmEmail, setSelectedPmEmail] = useState('')
  const [pmLinkSent, setPmLinkSent] = useState(false)

  // Load PM list from DB on mount
  useEffect(() => {
    supabase
      .from('property_managers')
      .select('name, email, title')
      .order('name')
      .then(({ data }) => {
        if (data) setPmManagers(data)
      })
  }, [])

  // Simple canvas drawing
  const setupCanvas = (canvas: HTMLCanvasElement | null) => {
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let drawing = false
    canvas.addEventListener('mousedown', () => { drawing = true })
    canvas.addEventListener('mouseup', () => { drawing = false })
    canvas.addEventListener('mouseleave', () => { drawing = false })
    canvas.addEventListener('mousemove', e => {
      if (!drawing) return
      const rect = canvas.getBoundingClientRect()
      ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top)
      ctx.strokeStyle = '#1a2744'
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top)
    })
    canvas.addEventListener('touchmove', e => {
      e.preventDefault()
      const touch = e.touches[0]
      const rect = canvas.getBoundingClientRect()
      ctx.lineTo(touch.clientX - rect.left, touch.clientY - rect.top)
      ctx.strokeStyle = '#1a2744'
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(touch.clientX - rect.left, touch.clientY - rect.top)
    }, { passive: false })
  }

  const clearCanvas = (ref: React.RefObject<HTMLCanvasElement>) => {
    const ctx = ref.current?.getContext('2d')
    if (ctx && ref.current) ctx.clearRect(0, 0, ref.current.width, ref.current.height)
  }

  const captureSignature = (ref: React.RefObject<HTMLCanvasElement>) =>
    ref.current?.toDataURL('image/png') ?? ''

  const handleTenantSign = async () => {
    setTenantSignError(null)
    const sig = captureSignature(tenantCanvasRef)
    const fullAddress = [forwarding.apt, forwarding.street, forwarding.city, forwarding.province, forwarding.postal]
      .filter(Boolean).join(', ')
    const { error: updateError } = await supabase.from('inspections').update({
      tenant_signed_at: new Date().toISOString(),
      tenant_signature_data: sig,
      tenant_agrees: tenantAgrees,
      tenant_disagreement_reason: tenantAgrees ? null : tenantDisagreement,
      forwarding_address: fullAddress || null,
      tenant_forwarding_apt:      forwarding.apt      || null,
      tenant_forwarding_street:   forwarding.street   || null,
      tenant_forwarding_city:     forwarding.city     || null,
      tenant_forwarding_province: forwarding.province || null,
      tenant_forwarding_postal:   forwarding.postal   || null,
      move_out_carpet_receipt:        carpetReceipt,
      move_out_possessions_removed:   possessionsRemoved,
      status: 'pm_signing',
    }).eq('id', inspection.id)

    if (updateError) {
      console.error('Tenant sign update failed:', updateError)
      setTenantSignError(updateError.message ?? 'Failed to save signature. Please try again.')
      return
    }

    await supabase.from('audit_logs').insert({
      inspection_id: inspection.id,
      user_id: (await supabase.auth.getUser()).data.user?.id,
      action: 'tenant_signed',
      details: { agrees: tenantAgrees },
    })
    setTenantSigned(true)
    router.refresh()
  }

  const handleLandlordSign = async () => {
    setLandlordSignError(null)
    const sig = captureSignature(landlordCanvasRef)
    const { error: updateError } = await supabase.from('inspections').update({
      landlord_signed_at: new Date().toISOString(),
      landlord_signature_data: sig,
      // Do NOT lock here — the inspection is only locked when "Lock & Generate PDF" is clicked.
      // Locking before the tenant signs would prevent them from ever signing.
      status: 'complete',
    }).eq('id', inspection.id)

    if (updateError) {
      console.error('PM sign update failed:', updateError)
      setLandlordSignError(updateError.message ?? 'Failed to save signature. Please try again.')
      return
    }

    await supabase.from('audit_logs').insert({
      inspection_id: inspection.id,
      user_id: (await supabase.auth.getUser()).data.user?.id,
      action: 'landlord_signed',
      details: {},
    })
    setLandlordSigned(true)
    router.refresh()
  }

  const { generateAndStore, generating, error: pdfError } = usePDFGeneration()
  const [genError, setGenError] = useState<string | null>(null)

  const handleLockAndGenerate = async () => {
    setLocking(true)
    setGenError(null)
    const result = await generateAndStore(inspection.id)
    setLocking(false)
    if (result) {
      router.push('/documents')
    } else {
      setGenError(pdfError ?? 'PDF generation failed — check console for details.')
    }
  }

  const handleSendLink = async () => {
    await fetch('/api/inspections/send-signing-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inspection_id: inspection.id, email: tenantEmail }),
    })
    setLinkSent(true)
  }

  const handleSendPmLink = async () => {
    if (!selectedPmEmail) return
    await fetch('/api/inspections/send-pm-signing-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inspection_id: inspection.id, email: selectedPmEmail }),
    })
    setPmLinkSent(true)
  }

  const bothSigned = tenantSigned && landlordSigned

  return (
    <div className="max-w-2xl space-y-5">
      {bothSigned && (
        <>
          <div className="bg-green-50 border border-green-200 rounded-xl px-5 py-4 flex items-center gap-3">
            <CheckCircle size={18} className="text-green-600 flex-shrink-0" />
            <div>
              <p className="text-sm font-medium text-green-800">Both parties have signed</p>
              <p className="text-xs text-green-600 mt-0.5">Ready to lock report and generate PDF</p>
            </div>
            <button
              onClick={handleLockAndGenerate}
              disabled={locking}
              className="ml-auto btn-teal flex items-center gap-2 text-sm"
            >
              <Lock size={14} />
              {locking ? 'Generating…' : 'Lock & Generate PDF'}
            </button>
          </div>
          {genError && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-3 text-sm text-red-700">
              ⚠️ {genError}
            </div>
          )}
        </>
      )}

      {/* Tenant Signature */}
      <div className="card">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-medium text-navy">Tenant Signature</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              {inspection.tenant_name} — Part III / IV
            </p>
          </div>
          {tenantSigned && (
            <span className="badge-success flex items-center gap-1">
              <CheckCircle size={11} /> Signed
            </span>
          )}
        </div>

        {!tenantSigned && (
          <>
            {/* If the inspection was locked by PM signing before tenant had a chance, surface a warning */}
            {isLocked && (
              <div className="mb-3 px-3 py-2.5 rounded-lg text-xs"
                style={{ background: '#fef9ee', border: '1px solid rgba(186,117,23,0.25)', color: '#854f0b' }}>
                ⚠️ The PM signed before your signature was captured. Please sign below — the PDF will be regenerated once both parties have signed.
              </div>
            )}
            {/* Agree / Disagree */}
            <div className="mb-4">
              <div className="flex gap-3">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="radio" checked={tenantAgrees} onChange={() => setTenantAgrees(true)} />
                  I agree this report fairly represents the condition of the rental unit
                </label>
              </div>
              <div className="flex items-start gap-2 mt-2">
                <input type="radio" checked={!tenantAgrees} onChange={() => setTenantAgrees(false)} className="mt-1" />
                <label className="flex-1 text-sm">
                  I do not agree — reason:
                  {!tenantAgrees && (
                    <textarea
                      className="input mt-1 text-xs"
                      value={tenantDisagreement}
                      onChange={e => setTenantDisagreement(e.target.value)}
                      placeholder="Describe disagreement…"
                    />
                  )}
                </label>
              </div>
            </div>

            {/* Move-Out Part IV declarations */}
            {inspection.type === 'move_out' && (
              <div
                className="mb-4 p-3 rounded-lg space-y-2"
                style={{ background: '#fef9ee', border: '1px solid rgba(186,117,23,0.2)' }}
              >
                <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: '#854f0b' }}>
                  Part IV — Move-Out Declarations
                </p>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={carpetReceipt}
                    onChange={e => setCarpetReceipt(e.target.checked)}
                  />
                  <span className="text-sm" style={{ color: '#123C3F' }}>
                    I have given the landlord a copy of the receipt for professional carpet and/or window cover cleaning
                  </span>
                </label>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={possessionsRemoved}
                    onChange={e => setPossessionsRemoved(e.target.checked)}
                  />
                  <span className="text-sm" style={{ color: '#123C3F' }}>
                    I have removed all my personal possessions from the residential property
                  </span>
                </label>
              </div>
            )}

            {/* Forwarding address (move-out) — structured 5-field layout */}
            {inspection.type === 'move_out' && (
              <div className="mb-4">
                <label className="label">Forwarding Address</label>
                <div className="grid grid-cols-6 gap-2">
                  <div className="col-span-1">
                    <input type="text" className="input text-xs" placeholder="Apt #"
                      value={forwarding.apt}
                      onChange={e => setForwarding(f => ({ ...f, apt: e.target.value }))} />
                  </div>
                  <div className="col-span-3">
                    <input type="text" className="input text-xs" placeholder="Street Address"
                      value={forwarding.street}
                      onChange={e => setForwarding(f => ({ ...f, street: e.target.value }))} />
                  </div>
                  <div className="col-span-2">
                    <input type="text" className="input text-xs" placeholder="City"
                      value={forwarding.city}
                      onChange={e => setForwarding(f => ({ ...f, city: e.target.value }))} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <input type="text" className="input text-xs" placeholder="Province (e.g. BC)"
                    value={forwarding.province}
                    onChange={e => setForwarding(f => ({ ...f, province: e.target.value }))} />
                  <input type="text" className="input text-xs" placeholder="Postal Code"
                    value={forwarding.postal}
                    onChange={e => setForwarding(f => ({ ...f, postal: e.target.value }))} />
                </div>
              </div>
            )}

            {/* Signature options */}
            <div className="flex gap-2 mb-3">
              <button
                onClick={() => setEmailMode(false)}
                className={`text-xs px-3 py-1.5 rounded-lg border ${!emailMode ? 'bg-navy text-white border-navy' : 'border-gray-200 text-gray-500'}`}
              >
                Sign here (in-person)
              </button>
              <button
                onClick={() => setEmailMode(true)}
                className={`text-xs px-3 py-1.5 rounded-lg border flex items-center gap-1.5 ${emailMode ? 'bg-navy text-white border-navy' : 'border-gray-200 text-gray-500'}`}
              >
                <Mail size={11} /> Send link via email
              </button>
            </div>

            {!emailMode ? (
              <>
                <canvas
                  ref={node => { if (node) { setupCanvas(node) } tenantCanvasRef.current = node }}
                  width={500}
                  height={120}
                  className="w-full border border-dashed border-gray-200 rounded-lg bg-gray-50 cursor-crosshair"
                />
                <div className="flex justify-between mt-2">
                  <button onClick={() => clearCanvas(tenantCanvasRef)} className="text-xs text-gray-400 hover:text-gray-600">
                    Clear
                  </button>
                  <button onClick={handleTenantSign} className="btn-teal text-xs px-4">
                    Confirm Tenant Signature
                  </button>
                </div>
                {tenantSignError && (
                  <div className="mt-2 px-3 py-2 rounded-lg text-xs"
                    style={{ background: '#fef2f2', border: '1px solid rgba(220,38,38,0.25)', color: '#991b1b' }}>
                    ⚠️ {tenantSignError}
                  </div>
                )}
              </>
            ) : (
              <div className="flex gap-2">
                <input
                  type="email"
                  className="input flex-1"
                  value={tenantEmail}
                  onChange={e => setTenantEmail(e.target.value)}
                  placeholder="tenant@email.com"
                />
                <button onClick={handleSendLink} className="btn-secondary text-xs px-4">
                  {linkSent ? '✓ Sent!' : 'Send Link'}
                </button>
              </div>
            )}
          </>
        )}

        {tenantSigned && (
          <div className="bg-green-50 rounded-lg p-3 text-xs text-green-700 space-y-1">
            <p>Signed on {new Date(inspection.tenant_signed_at).toLocaleString()}</p>
            {inspection.tenant_agrees === false && (
              <p className="text-amber-600">Tenant disagreement noted: {inspection.tenant_disagreement_reason}</p>
            )}
            {inspection.forwarding_address && (
              <p className="text-gray-500">Forwarding: {inspection.forwarding_address}</p>
            )}
            {inspection.type === 'move_out' && (
              <div className="text-gray-500 space-y-0.5 mt-1">
                <p>Carpet receipt provided: {inspection.move_out_carpet_receipt ? '✓ Yes' : '✗ No'}</p>
                <p>Possessions removed: {inspection.move_out_possessions_removed ? '✓ Yes' : '✗ No'}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Landlord / PM Signature */}
      <div className="card">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-medium text-navy">Property Manager Signature</h3>
            <p className="text-xs text-gray-400 mt-0.5">{inspection.property_manager_name}</p>
          </div>
          {landlordSigned && (
            <span className="badge-success flex items-center gap-1">
              <CheckCircle size={11} /> Signed
            </span>
          )}
        </div>

        {!landlordSigned && tenantSigned && (
          <>
            {/* Sign mode toggle */}
            <div className="flex gap-2 mb-3">
              <button
                onClick={() => setPmEmailMode(false)}
                className={`text-xs px-3 py-1.5 rounded-lg border ${!pmEmailMode ? 'bg-navy text-white border-navy' : 'border-gray-200 text-gray-500'}`}
              >
                Sign here (in-person)
              </button>
              <button
                onClick={() => setPmEmailMode(true)}
                className={`text-xs px-3 py-1.5 rounded-lg border flex items-center gap-1.5 ${pmEmailMode ? 'bg-navy text-white border-navy' : 'border-gray-200 text-gray-500'}`}
              >
                <Mail size={11} /> Send link via email
              </button>
            </div>

            {!pmEmailMode ? (
              <>
                <canvas
                  ref={node => { if (node) setupCanvas(node); landlordCanvasRef.current = node }}
                  width={500}
                  height={120}
                  className="w-full border border-dashed border-gray-200 rounded-lg bg-gray-50 cursor-crosshair"
                />
                <div className="flex justify-between mt-2">
                  <button onClick={() => clearCanvas(landlordCanvasRef)} className="text-xs text-gray-400 hover:text-gray-600">
                    Clear
                  </button>
                  <button onClick={handleLandlordSign} className="btn-teal text-xs px-4">
                    Confirm PM Signature
                  </button>
                </div>
                {landlordSignError && (
                  <div className="mt-2 px-3 py-2 rounded-lg text-xs"
                    style={{ background: '#fef2f2', border: '1px solid rgba(220,38,38,0.25)', color: '#991b1b' }}>
                    ⚠️ {landlordSignError}
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2">
                <label className="label">Select Property Manager</label>
                <select
                  className="input"
                  value={selectedPmEmail}
                  onChange={e => setSelectedPmEmail(e.target.value)}
                >
                  <option value="">— Choose a PM —</option>
                  {pmManagers.map(pm => (
                    <option key={pm.email} value={pm.email}>
                      {pm.name} ({pm.email})
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleSendPmLink}
                  disabled={!selectedPmEmail || pmLinkSent}
                  className="btn-secondary text-xs px-4 disabled:opacity-50"
                >
                  {pmLinkSent ? '✓ Link Sent!' : 'Send Signing Link'}
                </button>
                {pmLinkSent && (
                  <p className="text-xs text-green-600 mt-1">
                    Signing link sent to {selectedPmEmail}. Once the PM signs, this report will be marked complete.
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {!tenantSigned && !landlordSigned && (
          <p className="text-sm text-gray-400 text-center py-4">
            Awaiting tenant signature before PM can sign
          </p>
        )}

        {landlordSigned && (
          <div className="bg-green-50 rounded-lg p-3 text-xs text-green-700">
            Signed on {new Date(inspection.landlord_signed_at).toLocaleString()}
          </div>
        )}
      </div>
    </div>
  )
}
