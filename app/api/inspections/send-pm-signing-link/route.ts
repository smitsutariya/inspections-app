import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { randomBytes } from 'crypto'

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c] ?? c)
  )
}

export async function POST(request: Request) {
  const supabase = createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { inspection_id, email } = await request.json()

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!email || !emailRegex.test(email)) {
    return NextResponse.json({ error: 'Invalid email' }, { status: 400 })
  }

  const { data: inspection } = await supabase
    .from('inspections')
    .select('*, unit:units(unit_number, property:properties(name))')
    .eq('id', inspection_id)
    .single()

  if (!inspection) {
    return NextResponse.json({ error: 'Inspection not found' }, { status: 404 })
  }

  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  const signingUrl = `${process.env.NEXT_PUBLIC_APP_URL}/sign/pm/${token}`

  await supabase.from('inspections').update({
    pm_signing_token: token,
    pm_signing_token_expires_at: expiresAt,
    property_manager_name: email,
  }).eq('id', inspection_id)

  await supabase.from('audit_logs').insert({
    inspection_id,
    user_id: user.id,
    action: 'pm_link_sent',
    details: { email },
  })

  if (process.env.SENDGRID_API_KEY) {
    try {
      await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.SENDGRID_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: [{ email }],
          from: { email: process.env.SENDGRID_FROM_EMAIL ?? 'noreply@warringtonresidential.ca' },
          subject: `PM Signature Required — Unit ${inspection.unit?.unit_number}, ${inspection.unit?.property?.name}`,
          html: `
            <p>Hello,</p>
            <p>A condition inspection report is ready for your Property Manager signature.</p>
            <p><strong>Property:</strong> ${escapeHtml(inspection.unit?.property?.name ?? '')}, Unit ${escapeHtml(inspection.unit?.unit_number ?? '')}</p>
            <p><strong>Tenant:</strong> ${escapeHtml(inspection.tenant_name ?? '')}</p>
            <p><strong>Date:</strong> ${escapeHtml(inspection.inspection_date ?? '')}</p>
            <p>Please click the button below to review and sign:</p>
            <p>
              <a href="${signingUrl}"
                 style="background:#123C3F;color:#00A2AF;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;font-weight:600;">
                Sign Inspection Report
              </a>
            </p>
            <p>This link is valid for 7 days.</p>
            <p>Warrington Residential</p>
          `,
        }),
      })
    } catch (err) {
      console.error('SendGrid error:', (err as Error).message)
    }
  }

  return NextResponse.json({ success: true, signing_url: signingUrl })
}
