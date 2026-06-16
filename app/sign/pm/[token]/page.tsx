'use client'
import { useEffect, useState, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import Image from 'next/image'
import { CheckCircle, AlertCircle } from 'lucide-react'

export default function PMSignPage({ params }: { params: { token: string } }) {
  const supabase = createClient()
  const [inspection, setInspection] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [signed, setSigned] = useState(false)
  const [pmName, setPmName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    supabase
      .from('inspections')
      .select('*, unit:units(unit_number, property:properties(name, address))')
      .eq('pm_signing_token', params.token)
      .gt('pm_signing_token_expires_at', new Date().toISOString())
      .single()
      .then(({ data, error: err }) => {
        if (err || !data) {
          setError('Report not found or link has expired.')
          setLoading(false)
          return
        }
        if (data.landlord_signed_at) setSigned(true)
        setInspection(data)
        setPmName(data.property_manager_name ?? '')
        setLoading(false)
      })
  }, [params.token])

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
      ctx.strokeStyle = '#123C3F'; ctx.lineWidth = 2; ctx.lineCap = 'round'
      ctx.stroke(); ctx.beginPath(); ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top)
    })
    canvas.addEventListener('touchmove', e => {
      e.preventDefault()
      const touch = e.touches[0]
      const rect = canvas.getBoundingClientRect()
      ctx.lineTo(touch.clientX - rect.left, touch.clientY - rect.top)
      ctx.strokeStyle = '#123C3F'; ctx.lineWidth = 2; ctx.lineCap = 'round'
      ctx.stroke(); ctx.beginPath(); ctx.moveTo(touch.clientX - rect.left, touch.clientY - rect.top)
    }, { passive: false })
  }

  const handleSign = async () => {
    if (!inspection) return
    setSubmitting(true)
    const sig = canvasRef.current?.toDataURL('image/png') ?? ''
    await supabase.from('inspections').update({
      landlord_signed_at:       new Date().toISOString(),
      landlord_signature_data:  sig,
      property_manager_name:    pmName || inspection.property_manager_name,
      // Do NOT lock — only generateAndStore locks the inspection when the PDF is produced.
      status:                   'complete',
    }).eq('id', inspection.id)
    await supabase.from('audit_logs').insert({
      inspection_id: inspection.id,
      action: 'landlord_signed',
      details: { method: 'remote_link' },
    })
    setSigned(true)
    setSubmitting(false)
  }

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: '#F4F5F7' }}>
      <p style={{ color: '#4d7073', fontFamily: 'Satoshi, sans-serif', fontSize: 14 }}>Loading report…</p>
    </div>
  )

  if (error) return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: '#F4F5F7' }}>
      <div className="card max-w-sm w-full text-center">
        <AlertCircle size={32} className="mx-auto mb-3" style={{ color: '#991b1b' }} />
        <p style={{ fontFamily: 'Lora, serif', color: '#123C3F', fontSize: 16 }}>{error}</p>
        <p className="text-sm mt-2" style={{ color: '#4d7073' }}>Please contact the office for assistance.</p>
      </div>
    </div>
  )

  if (signed) return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: '#F4F5F7' }}>
      <div className="card max-w-sm w-full text-center">
        <div className="mb-4 flex justify-center">
          <Image src="/brand/logo-light-bg.jpg" alt="Warrington Residential" width={160} height={52} className="object-contain" />
        </div>
        <CheckCircle size={40} className="mx-auto mb-4" style={{ color: '#00A2AF' }} />
        <h1 style={{ fontFamily: 'Lora, serif', fontSize: 20, color: '#123C3F', marginBottom: 8 }}>
          Report Signed
        </h1>
        <p className="text-sm" style={{ color: '#4d7073', fontFamily: 'Satoshi, sans-serif' }}>
          Your signature has been recorded as Property Manager. The inspection report is now complete.
        </p>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen py-8 px-4" style={{ background: '#F4F5F7' }}>
      <div className="max-w-lg mx-auto">
        {/* Header */}
        <div className="text-center mb-6">
          <Image
            src="/brand/logo-light-bg.jpg"
            alt="Warrington Residential"
            width={180}
            height={60}
            className="mx-auto object-contain"
          />
        </div>

        {/* Inspection summary */}
        <div className="card mb-4">
          <h1 style={{ fontFamily: 'Lora, serif', fontSize: 20, color: '#123C3F', marginBottom: 4 }}>
            Property Manager Signature
          </h1>
          <p className="text-sm mb-4" style={{ color: '#4d7073' }}>
            Please review the details below and sign to finalise this inspection report.
          </p>
          <div className="p-3 rounded-lg text-xs space-y-1" style={{ background: '#F4F5F7', color: '#4d7073' }}>
            <p><span className="font-medium" style={{ color: '#123C3F' }}>Property:</span> {inspection?.unit?.property?.name}</p>
            <p><span className="font-medium" style={{ color: '#123C3F' }}>Unit:</span> {inspection?.unit?.unit_number}</p>
            <p><span className="font-medium" style={{ color: '#123C3F' }}>Tenant:</span> {inspection?.tenant_name}</p>
            <p><span className="font-medium" style={{ color: '#123C3F' }}>Date:</span> {inspection?.inspection_date}</p>
            <p><span className="font-medium" style={{ color: '#123C3F' }}>Type:</span> {inspection?.type === 'move_in' ? 'Move-In' : 'Move-Out'}</p>
            {inspection?.tenant_signed_at && (
              <p>
                <span className="font-medium" style={{ color: '#123C3F' }}>Tenant Signed:</span>{' '}
                {new Date(inspection.tenant_signed_at).toLocaleDateString('en-CA')}
              </p>
            )}
          </div>
        </div>

        {/* PM name field */}
        <div className="card mb-4">
          <div className="section-title">Your Name</div>
          <input
            type="text"
            className="input"
            value={pmName}
            onChange={e => setPmName(e.target.value)}
            placeholder="Property Manager full name"
          />
        </div>

        {/* Signature pad */}
        <div className="card mb-4">
          <div className="section-title">Your Signature</div>
          <p className="text-xs mb-3" style={{ color: '#4d7073' }}>Sign below using your mouse or finger</p>
          <canvas
            ref={node => { if (node) setupCanvas(node); canvasRef.current = node }}
            width={500}
            height={120}
            className="w-full rounded-lg touch-none"
            style={{ border: '1.5px dashed rgba(18,60,63,0.2)', background: '#F4F5F7', cursor: 'crosshair' }}
          />
          <button
            onClick={() => {
              const ctx = canvasRef.current?.getContext('2d')
              if (ctx && canvasRef.current) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height)
            }}
            className="text-xs mt-2"
            style={{ color: '#4d7073' }}
          >
            Clear signature
          </button>
        </div>

        <button
          onClick={handleSign}
          disabled={submitting}
          className="w-full py-3 rounded-md text-sm font-medium disabled:opacity-50"
          style={{ background: '#123C3F', color: '#00A2AF', fontFamily: 'Satoshi, sans-serif' }}
        >
          {submitting ? 'Submitting…' : 'Submit PM Signature'}
        </button>

        <p className="text-center text-xs mt-4" style={{ color: '#4d7073', fontFamily: 'Satoshi, sans-serif' }}>
          By submitting your signature you confirm the details of this inspection report as Property Manager.
        </p>

        <div className="text-center mt-6">
          <Image
            src="/brand/logo-light-bg.jpg"
            alt="Warrington Residential"
            width={100}
            height={34}
            className="mx-auto object-contain opacity-40"
          />
          <p className="text-xs mt-1" style={{ color: '#4d7073', fontFamily: 'Satoshi, sans-serif' }}>
            1030 W Georgia St, Suite #300, Vancouver, BC V6E 2Y3
          </p>
        </div>
      </div>
    </div>
  )
}
