'use client'
import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'

const CASCADES: [number,number,number] = [18, 60, 63]
const PACIFIC:  [number,number,number] = [27, 91, 95]
const CALYPSO:  [number,number,number] = [0, 162, 175]
const CHALK:    [number,number,number] = [225, 229, 238]
const SILVER:   [number,number,number] = [244, 245, 247]
const WHITE:    [number,number,number] = [255, 255, 255]
const MGRAY:    [number,number,number] = [77, 112, 115]

const CODE: Record<string, string> = {
  satisfactory: 'OK', cleaning: 'C', damaged: 'D',
  painting: 'P', missing: 'M', wear_tear: 'W', stained: 'S',
}

// Load logo from public folder at runtime — avoids black-background embed issue
async function loadLogoBase64(): Promise<string | null> {
  try {
    const res = await fetch('/brand/logo-sidebar.jpg')
    const blob = await res.blob()
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const b64 = (reader.result as string).split(',')[1]
        resolve(b64)
      }
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

export function usePDFGeneration() {
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const supabase = createClient()

  const generateAndStore = async (inspectionId: string) => {
    setGenerating(true)
    setError(null)

    try {
      const insp_res = await supabase
        .from('inspections')
        .select('*, unit:units(unit_number, property:properties(*))')
        .eq('id', inspectionId)
        .single()
      const inspection = insp_res.data
      if (!inspection) throw new Error('Inspection not found')

      const isMoveOut = inspection.type === 'move_out'

      // For move-out: fetch linked move-in responses, inspection details, and deposit
      let moveInMap: Record<string, any> = {}
      let moveInInspection: any = null
      let moveInDeposit: any = null
      if (isMoveOut && inspection.move_in_inspection_id) {
        const [{ data: miResps }, { data: miInsp }, { data: miDep }] = await Promise.all([
          supabase.from('inspection_responses').select('*').eq('inspection_id', inspection.move_in_inspection_id),
          supabase.from('inspections').select('*').eq('id', inspection.move_in_inspection_id).single(),
          supabase.from('deposit_statements').select('*').eq('inspection_id', inspection.move_in_inspection_id).maybeSingle(),
        ])
        moveInMap = Object.fromEntries((miResps ?? []).map((r: any) => [r.item_id, r]))
        moveInInspection = miInsp
        moveInDeposit = miDep
      }

      const [
        { data: sections },
        { data: items },
        { data: responses },
        { data: photos },
        { data: depositRaw },
        { data: sectionInitialsRaw },
      ] = await Promise.all([
        supabase.from('inspection_sections').select('*').order('display_order'),
        supabase.from('inspection_items').select('*').order('display_order'),
        supabase.from('inspection_responses').select('*').eq('inspection_id', inspectionId),
        supabase.from('inspection_photos').select('*').eq('inspection_id', inspectionId),
        supabase.from('deposit_statements').select('*').eq('inspection_id', inspectionId).maybeSingle(),
        supabase.from('inspection_section_initials').select('*').eq('inspection_id', inspectionId),
      ])

      // For move-out: if no deposit statement on this inspection yet, fall back to
      // the linked move-in deposit so the security deposit amount is always visible.
      const deposit = depositRaw ?? (isMoveOut ? moveInDeposit : null)

      // For move-out: also fetch the move-in initials (shown in the left column)
      let moveInInitialsRaw: any[] = []
      if (isMoveOut && inspection.move_in_inspection_id) {
        const { data } = await supabase
          .from('inspection_section_initials')
          .select('*')
          .eq('inspection_id', inspection.move_in_inspection_id)
        moveInInitialsRaw = data ?? []
      }

      // Maps: section_id → { landlord_initials, tenant_initials }
      const initialsMap = Object.fromEntries(
        (sectionInitialsRaw ?? []).map((r: any) => [r.section_id, r])
      )
      const moveInInitialsMap = Object.fromEntries(
        moveInInitialsRaw.map((r: any) => [r.section_id, r])
      )

      const respMap = Object.fromEntries((responses ?? []).map((r: any) => [r.item_id, r]))
      const bySection: Record<string, any[]> = {}
      for (const item of items ?? []) {
        if (!bySection[item.section_id]) bySection[item.section_id] = []
        bySection[item.section_id].push({
          ...item,
          response: respMap[item.id] ?? null,
          moveInResponse: moveInMap[item.id] ?? null,
        })
      }
      const sectionsWithItems = (sections ?? []).map((s: any) => ({
        ...s,
        items: (bySection[s.id] ?? []).sort((a: any, b: any) => a.display_order - b.display_order),
      }))

      // Load logo from public folder
      const logoB64 = await loadLogoBase64()

      const jsPDFMod = await import('jspdf')
      const jsPDF = jsPDFMod.default
      const atMod = await import('jspdf-autotable')
      // jspdf-autotable may expose the function as .default (ESM) or as the module itself (CJS)
      const autoTable = (typeof atMod.default === 'function' ? atMod.default : atMod) as any

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
      const pw = doc.internal.pageSize.getWidth()
      const ph = doc.internal.pageSize.getHeight()
      const m = 12          // tighter margins = more usable width
      const cw = pw - m * 2
      const property = inspection.unit?.property

      // ── Header ─────────────────────────────────────────────────────────
      const addHeader = () => {
        // Dark teal background
        doc.setFillColor(...CASCADES)
        doc.rect(0, 0, pw, 26, 'F')
        // Calypso accent strip at bottom of header
        doc.setFillColor(...CALYPSO)
        doc.rect(0, 23, pw, 3, 'F')

        // Logo from public folder — loaded as JPEG, white/teal content on dark bg
        if (logoB64) {
          try {
            // Logo is 563x217px (ratio 2.59:1). At 50mm wide: height = 50/2.59 = 19.3mm
            doc.addImage(logoB64, 'JPEG', 8, 3, 50, 19)
          } catch {
            // Fallback text
            doc.setTextColor(...WHITE)
            doc.setFont('helvetica', 'bold')
            doc.setFontSize(10)
            doc.text('WARRINGTON RESIDENTIAL', 14, 15)
          }
        } else {
          doc.setTextColor(...WHITE)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(10)
          doc.text('WARRINGTON RESIDENTIAL', 14, 15)
        }

        // Report title (right side)
        doc.setTextColor(...WHITE)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(10)
        doc.text('CONDITION INSPECTION REPORT', pw - m, 13, { align: 'right' })
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7.5)
        doc.setTextColor(...CHALK)
        doc.text(isMoveOut ? 'Move-Out Inspection' : 'Move-In Inspection', pw - m, 20, { align: 'right' })
        doc.setTextColor(40, 40, 40)
      }

      // ── Footer ──────────────────────────────────────────────────────────
      const addFooter = (page: number, total: number) => {
        doc.setFillColor(...SILVER)
        doc.rect(0, ph - 11, pw, 11, 'F')
        doc.setFillColor(...CALYPSO)
        doc.rect(0, ph - 11, pw, 1, 'F')
        doc.setTextColor(...MGRAY)
        doc.setFontSize(7)
        doc.setFont('helvetica', 'normal')
        doc.text(`Page ${page} of ${total}`, m, ph - 3.5)
        doc.text('Warrington Residential - Condition Inspection Report', pw / 2, ph - 3.5, { align: 'center' })
        doc.text(new Date().toLocaleDateString('en-CA'), pw - m, ph - 3.5, { align: 'right' })
      }

      // ── Section label ───────────────────────────────────────────────────
      const secLabel = (label: string, y: number) => {
        doc.setFillColor(...PACIFIC)
        doc.rect(m, y, cw, 6.5, 'F')
        doc.setFillColor(...CALYPSO)
        doc.rect(m, y, 3, 6.5, 'F')
        doc.setTextColor(...WHITE)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8)
        doc.text(label.toUpperCase(), m + 6, y + 4.5)
        doc.setTextColor(40, 40, 40)
        return y + 6.5
      }

      // ── Code badge ──────────────────────────────────────────────────────
      const drawBadge = (code: string, x: number, y: number, rowH: number) => {
        if (!code) return
        const isDmg = code === 'D'
        const isOK  = code === 'OK'
        if (isDmg)      doc.setFillColor(254, 226, 226)
        else if (isOK)  doc.setFillColor(220, 252, 231)
        else            doc.setFillColor(...CHALK)
        doc.roundedRect(x, y + 1.5, 14, rowH - 3, 1, 1, 'F')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7)
        if (isDmg)      doc.setTextColor(153, 27, 27)
        else if (isOK)  doc.setTextColor(22, 101, 52)
        else            doc.setTextColor(...PACIFIC)
        // Vertically center text in badge (badge occupies y+1.5 → y+rowH-1.5)
        doc.text(code, x + 7, y + rowH / 2 + 1.2, { align: 'center' })
      }

      // ── Checkbox helper (avoids unicode rendering issues in Helvetica) ──────
      // Draws a 3.5×3.5mm square at (x, y-3) so it visually aligns with text at y.
      // checked=true → fills with an X; checked=false → empty box.
      const drawCB = (x: number, ty: number, checked: boolean) => {
        const s = 3.5
        const bx = x, by = ty - 3.2
        doc.setDrawColor(...PACIFIC)
        doc.setLineWidth(0.35)
        doc.rect(bx, by, s, s)
        if (checked) {
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(7)
          doc.setTextColor(...PACIFIC)
          doc.text('X', bx + s / 2, by + s - 0.4, { align: 'center' })
        }
        doc.setLineWidth(0.2)
        doc.setDrawColor(...CHALK)
      }

      // ── YES / NO checkbox pair (for carpet/possessions RTB declarations) ──
      // Draws "[ ] YES  [ ] NO" on the right margin at text baseline ty.
      const drawYesNo = (ty: number, isYes: boolean | null) => {
        const s = 3.5
        const rx = pw - m - 36   // right-aligned
        // YES
        drawCB(rx, ty, isYes === true)
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(60, 60, 60)
        doc.text('YES', rx + s + 1, ty)
        // NO
        drawCB(rx + 16, ty, isYes === false)
        doc.text('NO', rx + 16 + s + 1, ty)
        doc.setFont('helvetica', 'normal')
      }

      // ── Deposit table helper ──────────────────────────────────────────────
      // moveInMode=true → charges column greyed-out (to be filled at move-out),
      //                    balance box shows "Total Deposits Received" (not a refund calc).
      const drawDepositTable = (startY: number, moveInMode = false): number => {
        const fmt = (n: number) => `$${Number(n ?? 0).toFixed(2)}`
        const chargeKeys = ['unpaid_rent','liquidated_damages','carpet_cleaning','window_cover_cleaning','suite_cleaning','painting','repair_replacement','key_fob_replacement','pet_damage','other_charges']
        const depKeys    = ['security_deposit','key_deposit','accrued_interest','other_deposit']
        const suiteHrs = Number((deposit as any)?.suite_cleaning_hours ?? 0)
        const chargeLabels = [
          'Unpaid Rent / Late Fees','Liquidated Damages','Carpet Cleaning','Window Cover Cleaning',
          suiteHrs > 0 ? `Suite Cleaning (${suiteHrs} hrs)` : 'Suite Cleaning',
          'Painting','Repair / Replacement','Key/FOB Replacement','Pet Damage','Other Charges',
        ]
        const depLabels = ['Security Deposit','Key Deposit','Accrued Interest','Other Deposit']
        const dep = deposit ?? {}
        const totalDeps    = depKeys.reduce((s, k) => s + Number((dep as any)[k] ?? 0), 0)
        const totalCharges = moveInMode ? 0 : chargeKeys.reduce((s, k) => s + Number((dep as any)[k] ?? 0), 0)
        const balance      = totalDeps - totalCharges

        const DIM: [number, number, number] = [168, 180, 180]  // grey for muted cells

        const rows = chargeKeys.map((k, i) => [
          moveInMode
            ? { content: chargeLabels[i], styles: { textColor: DIM, fontStyle: 'italic' } }
            : chargeLabels[i],
          moveInMode
            ? { content: '—', styles: { textColor: DIM, halign: 'right' as const } }
            : { content: fmt(Number((dep as any)[k] ?? 0)), styles: { halign: 'right' as const } },
          depLabels[i] ?? '',
          i < depKeys.length ? fmt(Number((dep as any)[depKeys[i]] ?? 0)) : '',
        ])

        // Totals row
        rows.push([
          moveInMode
            ? { content: '(Charges determined at move-out)', styles: { fontStyle: 'italic', fillColor: [238, 242, 242] as any, textColor: DIM } }
            : { content: 'A. Balance Due to Landlord', styles: { fontStyle: 'bold', fillColor: CHALK as any } },
          moveInMode
            ? { content: '', styles: { fillColor: [238, 242, 242] as any } }
            : { content: fmt(totalCharges), styles: { fontStyle: 'bold', fillColor: CHALK as any, halign: 'right' as const } },
          { content: 'B. Total Deposits', styles: { fontStyle: 'bold', fillColor: CHALK as any } },
          { content: fmt(totalDeps), styles: { fontStyle: 'bold', fillColor: CHALK as any, halign: 'right' as const } },
        ] as any)

        autoTable(doc, {
          startY, margin: { left: m, right: m },
          head: [[
            moveInMode
              ? { content: 'Charges to Tenant', styles: { fillColor: [88, 118, 120], textColor: [170, 188, 190] } }
              : 'Charges to Tenant',
            moveInMode
              ? { content: '(move-out)', styles: { fillColor: [88, 118, 120], textColor: [170, 188, 190], fontStyle: 'italic' } }
              : 'Amount',
            'Deposits Received',
            'Amount',
          ]],
          body: rows,
          headStyles: { fillColor: PACIFIC, textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
          bodyStyles: { fontSize: 7.5 },
          columnStyles: { 1: { halign: 'right' }, 3: { halign: 'right' } },
          alternateRowStyles: { fillColor: SILVER },
          theme: 'grid',
        })

        let y2 = (doc as any).lastAutoTable.finalY + 4
        if (y2 > ph - 24) { doc.addPage(); addHeader(); y2 = 32 }

        if (moveInMode) {
          // Move-in: show "Total Deposits Received" box — no misleading refund calculation
          doc.setFillColor(...PACIFIC)
          doc.roundedRect(m, y2, cw, 14, 2, 2, 'F')
          doc.setFillColor(...CALYPSO)
          doc.rect(m, y2 + 11, cw, 3, 'F')
          doc.setFont('helvetica', 'bold'); doc.setFontSize(9)
          doc.setTextColor(...CHALK)
          doc.text('Total Deposits Received:', m + 4, y2 + 8.5)
          doc.setTextColor(...CALYPSO)
          doc.text(fmt(totalDeps), pw - m - 4, y2 + 8.5, { align: 'right' })
          y2 += 18
          doc.setFont('helvetica', 'italic'); doc.setFontSize(7); doc.setTextColor(...MGRAY)
          doc.text('Charges and balance will be calculated at end of tenancy (move-out).', m + 2, y2)
          y2 += 8
        } else {
          // Move-out: balance box + forfeit/overage declarations
          doc.setFillColor(...CASCADES)
          doc.roundedRect(m, y2, cw, 14, 2, 2, 'F')
          doc.setFillColor(...CALYPSO)
          doc.rect(m, y2 + 11, cw, 3, 'F')
          doc.setFont('helvetica', 'bold'); doc.setFontSize(9)
          doc.setTextColor(...CHALK)
          doc.text(balance >= 0 ? 'Refund Due to Tenant:' : 'Amount Owing to Landlord:', m + 4, y2 + 8.5)
          doc.setTextColor(balance >= 0 ? 159 : 240, balance >= 0 ? 225 : 149, balance >= 0 ? 203 : 149)
          doc.text(`$${Math.abs(balance).toFixed(2)}`, pw - m - 4, y2 + 8.5, { align: 'right' })
          y2 += 18

          const fmt2 = (n: number) => `$${Number(n ?? 0).toFixed(2)}`
          const tenantNm = inspection.tenant_name ?? '___'

          // Preamble
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60, 60, 60)
          const preamble = 'I agree with the amounts noted above and authorize deduction of the Balance Due To Landlord from my Security Deposit and/or Other Deposit(s). If the total amount owing to the Landlord exceeds my deposit(s), I agree to pay the Landlord the excess amount.'
          const pls = doc.splitTextToSize(preamble, cw)
          doc.text(pls, m, y2); y2 += pls.length * 4.5 + 4

          // Forfeit declaration
          const forfeitAmt = fmt2((dep as any).tenant_forfeit_amount ?? 0)
          const forfeitChecked = !!(dep as any).tenant_forfeit_checked
          drawCB(m, y2, forfeitChecked)
          const forfeitLine = `I, ${tenantNm}, agree to forfeit from my security deposit the amount of ${forfeitAmt} for suite damages / cleaning / other.`
          const fls = doc.splitTextToSize(forfeitLine, cw - 8)
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60, 60, 60)
          doc.text(fls, m + 7, y2); y2 += Math.max(fls.length * 4.5, 5) + 3

          // Overage declaration
          const overageAmt  = fmt2((dep as any).tenant_overage_amount ?? 0)
          const overageChecked = !!(dep as any).tenant_overage_checked
          drawCB(m, y2, overageChecked)
          const ovLine = `* I agree to pay the sum of ${overageAmt} in addition to my security deposit(s) for the balance owing to the Landlord.`
          const ols = doc.splitTextToSize(ovLine, cw - 8)
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60, 60, 60)
          doc.text(ols, m + 7, y2); y2 += Math.max(ols.length * 4.5, 5) + 4

          // Footnote for * line
          doc.setFont('helvetica', 'italic'); doc.setFontSize(6.5); doc.setTextColor(...MGRAY)
          doc.text('* indicates amount owing in addition to the Security Deposit(s) received as per Line B.', m, y2)
          y2 += 6
        }
        return y2
      }

      // ════════════════════════════════════════════════════════════════════
      // PAGE 1: Important Notice + Tenancy Info
      // ════════════════════════════════════════════════════════════════════
      addHeader()
      let y = 32

      // Important notice box
      doc.setFillColor(225, 245, 246)
      doc.setDrawColor(...CALYPSO)
      doc.roundedRect(m, y, cw, 34, 2, 2, 'FD')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...PACIFIC)
      doc.text('IMPORTANT NOTICE', m + 4, y + 7)
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(40, 40, 40)
      const noticeText = 'Failure by the landlord to offer and participate in a condition inspection will result in the landlord losing the right to claim against the Security Deposit. Failure by the tenant to participate will result in the tenant forfeiting the deposit to the landlord.'
      const noticeLines = doc.splitTextToSize(noticeText, cw - 8)
      doc.text(noticeLines, m + 4, y + 14)
      y += 40

      // Notices — 2 side-by-side columns to save vertical space
      const notices = [
        '1. This report must be completed and signed by the landlord and tenant at the beginning and end of tenancy.',
        '2. Both parties must sign on move-in and again on move-out.',
        '3. A copy of the move-in report must be given to the tenant within 7 days of the inspection.',
        '4. A copy of the move-out report must be given within 15 days after the inspection or forwarding address receipt.',
      ]
      const halfNoticeW = (cw - 5) / 2
      let nL = y, nR = y
      ;[notices[0], notices[1]].forEach(n => {
        const ls = doc.splitTextToSize(n, halfNoticeW)
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60, 60, 60)
        doc.text(ls, m, nL); nL += ls.length * 4.5 + 2
      })
      ;[notices[2], notices[3]].forEach(n => {
        const ls = doc.splitTextToSize(n, halfNoticeW)
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60, 60, 60)
        doc.text(ls, m + halfNoticeW + 5, nR); nR += ls.length * 4.5 + 2
      })
      y = Math.max(nL, nR) + 4

      y = secLabel('Part I - Tenancy Information', y) + 4

      // Full-width common fields helper (tenant, landlord, address)
      const drawInfoRow = (label: string, value: string, labelW: number = 58) => {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...PACIFIC)
        doc.text(label + ':', m, y)
        doc.setFont('helvetica', 'normal'); doc.setTextColor(40, 40, 40)
        const lines = doc.splitTextToSize(String(value), pw - m - m - labelW - 2)
        doc.text(lines, m + labelW, y)
        doc.setDrawColor(...CHALK)
        doc.line(m, y + lines.length * 4.5, pw - m, y + lines.length * 4.5)
        y += lines.length * 4.5 + 3
      }

      drawInfoRow("Tenant(s) Full Name(s)", inspection.tenant_name ?? '')
      const phoneStr = [
        inspection.tenant_phone_home ? `Home: ${inspection.tenant_phone_home}` : '',
        inspection.tenant_phone_cell ? `Cell: ${inspection.tenant_phone_cell}` : '',
      ].filter(Boolean).join('   ')
      if (phoneStr) drawInfoRow("Tenant Phone", phoneStr)
      drawInfoRow("Landlord's Name", property?.landlord_name ?? 'Warrington Residential')
      drawInfoRow("Landlord's Address for Service", property?.landlord_address ?? '')
      drawInfoRow("Address of Rental Unit Inspected",
        `Unit ${inspection.unit?.unit_number}, ${property?.address}, ${property?.city}, ${property?.province}`)
      y += 3

      // ── Move-In / Move-Out info blocks side-by-side (2 columns) ────────
      const miColW = (cw - 5) / 2
      const rxStart = m + miColW + 5

      // Column sub-headers
      const drawTenancyHeader = (label: string, x: number, muted: boolean) => {
        doc.setFillColor(muted ? 248 : 240, 249, 250)
        doc.rect(x, y, miColW, 6, 'F')
        doc.setFillColor(muted ? 190 : 0, muted ? 205 : 162, muted ? 205 : 175)
        doc.rect(x, y, 2, 6, 'F')
        doc.setFont('helvetica', muted ? 'italic' : 'bold')
        doc.setFontSize(muted ? 7 : 7.5)
        doc.setTextColor(muted ? 148 : 27, muted ? 163 : 91, muted ? 163 : 95)
        doc.text(label, x + 5, y + 4.2)
      }
      drawTenancyHeader('MOVE-IN', m, false)
      drawTenancyHeader(
        isMoveOut ? 'MOVE-OUT' : 'MOVE-OUT  (to be completed at end of tenancy)',
        rxStart, !isMoveOut
      )
      y += 8

      // Per-column row helper — draws one labelled value row and returns next Y
      const tenRowH = 6.5
      const drawTenRow = (label: string, value: string, x: number, colY: number, muted: boolean): number => {
        const lblW = 40
        if (muted) {
          doc.setFont('helvetica', 'italic'); doc.setFontSize(6.5); doc.setTextColor(150, 165, 165)
          doc.text(label + ':', x, colY + tenRowH - 2.5)
          doc.setFont('helvetica', 'normal'); doc.setTextColor(180, 190, 190)
        } else {
          doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(...PACIFIC)
          doc.text(label + ':', x, colY + tenRowH - 2.5)
          doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(40, 40, 40)
        }
        const lines = doc.splitTextToSize(String(value), miColW - lblW - 2)
        doc.text(lines[0] + (lines.length > 1 ? '…' : ''), x + lblW, colY + tenRowH - 2.5)
        doc.setDrawColor(muted ? 210 : 215, muted ? 215 : 228, muted ? 215 : 228)
        doc.line(x, colY + tenRowH, x + miColW, colY + tenRowH)
        doc.setTextColor(40, 40, 40)
        return colY + tenRowH
      }

      const miSource = isMoveOut && moveInInspection ? moveInInspection : inspection
      const blankIfMoveIn = (val: string) => isMoveOut ? val : ''

      const miRows: [string, string][] = [
        ["Agent (if applicable)", miSource.tenant_agent_name ?? ''],
        ["Possession Date",       miSource.possession_date ?? ''],
        ["Inspecting Agent",      miSource.move_in_inspecting_agent ?? miSource.resident_manager_name ?? ''],
        ["Move-In Insp. Date",    isMoveOut ? (moveInInspection?.inspection_date ?? '') : (inspection.inspection_date ?? '')],
      ]
      const moRows: [string, string][] = [
        ["Agent (if applicable)", blankIfMoveIn(inspection.tenant_agent_name ?? '')],
        ["Move-Out Date",         blankIfMoveIn(inspection.end_of_tenancy_date ?? inspection.move_out_date ?? '')],
        ["Inspecting Agent",      blankIfMoveIn(inspection.move_out_inspecting_agent ?? inspection.resident_manager_name ?? '')],
        ["Move-Out Insp. Date",   blankIfMoveIn(inspection.inspection_date ?? '')],
      ]

      let leftColY = y, rightColY = y
      miRows.forEach(([l, v]) => { leftColY  = drawTenRow(l, v, m,        leftColY,  false) })
      moRows.forEach(([l, v]) => { rightColY = drawTenRow(l, v, rxStart,  rightColY, !isMoveOut) })
      y = Math.max(leftColY, rightColY) + 5

      // ════════════════════════════════════════════════════════════════════
      // Part II — Living Areas: starts on same page if ≥60mm left, else new page
      // ════════════════════════════════════════════════════════════════════
      if (y + 60 > ph - 14) { doc.addPage(); addHeader(); y = 32 } else { y += 2 }
      y = secLabel('Part II - Living Areas Condition', y) + 3

      // Legend
      doc.setFillColor(...CHALK)
      doc.rect(m, y, cw, 7, 'F')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(...PACIFIC)
      doc.text('OK=Satisfactory  C=Cleaning  D=Damaged  P=Painting  M=Missing  W=Wear & Tear  S=Stained', m + 2, y + 4.5)
      y += 10

      // Column layout — all widths must sum to exactly cw
      const rowH   = 7
      const codeW  = 18
      const moComW = isMoveOut ? 52 : 40
      const itemW  = isMoveOut ? 45 : 42
      const miComW = cw - itemW - codeW - moComW - codeW
      const xItem   = m
      const xMICom  = xItem + itemW
      const xMICode = xMICom + miComW
      const xMOCom  = xMICode + codeW
      const xMOCode = xMOCom + moComW

      for (const section of sectionsWithItems) {
        const sItems = section.items ?? []
        // Skip entirely empty sections — no move-in or move-out responses on any item
        const hasAnyData = sItems.some((item: any) => {
          const r  = item.response
          const mr = item.moveInResponse
          return (r  && (r.move_in_code  || r.move_out_code  || r.move_in_comment  || r.move_out_comment)) ||
                 (mr && (mr.move_in_code || mr.move_in_comment))
        })
        if (!sItems.length || !hasAnyData) continue
        if (y > ph - 50) { doc.addPage(); addHeader(); y = 32 }

        // Section header row (compact: 6mm)
        doc.setFillColor(...CHALK); doc.setDrawColor(...CALYPSO)
        doc.rect(m, y, cw, 6, 'F')
        doc.setFillColor(...CALYPSO); doc.rect(m, y, 3, 6, 'F')
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...CASCADES)
        doc.text(section.name, m + 6, y + 4.2)
        y += 6

        // Group label row (compact: 4mm)
        doc.setFillColor(240, 249, 250); doc.rect(m, y, cw, 4, 'F')
        doc.setFillColor(225, 245, 246)
        doc.rect(xMICom, y, miComW + codeW, 4, 'F')
        doc.setFillColor(isMoveOut ? 225 : 244, 245, isMoveOut ? 246 : 246)
        doc.rect(xMOCom, y, moComW + codeW, 4, 'F')
        doc.setDrawColor(...CALYPSO)
        doc.line(xMOCom, y, xMOCom, y + 4)
        doc.setFont('helvetica', 'bold'); doc.setFontSize(5.5); doc.setTextColor(...PACIFIC)
        doc.text('MOVE-IN', xMICom + (miComW + codeW) / 2, y + 3, { align: 'center' })
        if (isMoveOut) {
          doc.text('MOVE-OUT', xMOCom + (moComW + codeW) / 2, y + 3, { align: 'center' })
        } else {
          doc.setTextColor(165, 180, 180)
          doc.text('MOVE-OUT (to be completed at end of tenancy)', xMOCom + (moComW + codeW) / 2, y + 3, { align: 'center' })
        }
        y += 4

        // Column header row (compact: 5mm)
        doc.setFillColor(248, 250, 250); doc.rect(m, y, cw, 5, 'F')
        doc.setDrawColor(215, 228, 228)
        doc.line(xMICode, y, xMICode, y + 5)
        doc.line(xMOCom, y, xMOCom, y + 5)
        doc.line(xMOCode, y, xMOCode, y + 5)
        doc.setFont('helvetica', 'bold'); doc.setFontSize(6); doc.setTextColor(...MGRAY)
        doc.text('Item', xItem + 1, y + 3.5)
        doc.text('Comment', xMICom + 1, y + 3.5)
        doc.text('Code', xMICode + 1, y + 3.5)
        if (!isMoveOut) { doc.setTextColor(170, 185, 185); doc.setFont('helvetica', 'italic') }
        doc.text('Comment', xMOCom + 1, y + 3.5)
        doc.text('Code', xMOCode + 1, y + 3.5)
        doc.setFont('helvetica', 'bold'); doc.setTextColor(...MGRAY)
        y += 5

        sItems.forEach((item: any, idx: number) => {
          if (y > ph - 30) { doc.addPage(); addHeader(); y = 32 }

          // Data sources
          const miResp = isMoveOut ? item.moveInResponse : item.response
          const moResp = isMoveOut ? item.response       : null

          const miCode    = miResp?.move_in_code    ? CODE[miResp.move_in_code]    ?? '' : ''
          const miComment = miResp?.move_in_comment  ?? ''
          const moCode    = moResp?.move_out_code   ? CODE[moResp.move_out_code]   ?? '' : ''
          const moComment = moResp?.move_out_comment ?? ''

          // Alternating row bg
          if (idx % 2 === 0) {
            doc.setFillColor(252, 254, 254); doc.rect(m, y, cw, rowH, 'F')
          }

          // Item name (wrap if needed)
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(30, 30, 30)
          const itemLines = doc.splitTextToSize(item.name, itemW - 2)
          doc.text(itemLines[0], xItem + 1, y + 5)

          // Move-In comment
          if (miComment) {
            const clip = miComment.length > 32 ? miComment.slice(0, 29) + '...' : miComment
            doc.setFontSize(6.5); doc.setTextColor(70, 70, 70)
            doc.text(clip, xMICom + 1, y + 5)
          }

          // Move-In code badge
          if (miCode) drawBadge(miCode, xMICode + 2, y, rowH)

          if (isMoveOut) {
            // Move-Out comment
            if (moComment) {
              const clip2 = moComment.length > 32 ? moComment.slice(0, 29) + '...' : moComment
              doc.setFontSize(6.5); doc.setTextColor(70, 70, 70)
              doc.text(clip2, xMOCom + 1, y + 5)
            }
            // Move-Out code badge
            if (moCode) drawBadge(moCode, xMOCode + 2, y, rowH)
          } else {
            // Move-in report: blank move-out columns with light background + dashed border
            // Comment column — blank with dashed border
            doc.setFillColor(250, 251, 251)
            doc.rect(xMOCom, y + 0.5, moComW - 0.5, rowH - 1, 'F')
            doc.setDrawColor(200, 210, 210)
            doc.setLineDashPattern([1.5, 1.5], 0)
            doc.rect(xMOCom, y + 0.5, moComW - 0.5, rowH - 1)
            doc.setLineDashPattern([], 0)

            // Code column — blank with dashed border
            doc.setFillColor(250, 251, 251)
            doc.rect(xMOCode, y + 0.5, codeW - 0.5, rowH - 1, 'F')
            doc.setDrawColor(200, 210, 210)
            doc.setLineDashPattern([1.5, 1.5], 0)
            doc.rect(xMOCode, y + 0.5, codeW - 0.5, rowH - 1)
            doc.setLineDashPattern([], 0)

            // Reset draw color
            doc.setDrawColor(...CHALK)
          }

          // Vertical column dividers (subtle)
          doc.setDrawColor(235, 240, 240)
          doc.line(xMICode, y, xMICode, y + rowH)
          doc.line(xMOCom, y, xMOCom, y + rowH)
          doc.line(xMOCode, y, xMOCode, y + rowH)
          // Row bottom divider
          doc.setDrawColor(...CHALK); doc.line(m, y + rowH, m + cw, y + rowH)
          doc.setTextColor(40, 40, 40)
          y += rowH
        })

        // Initials line per section — use captured values, fall back to blank lines
        const miInitials = isMoveOut
          ? (moveInInitialsMap[section.id] ?? {})
          : (initialsMap[section.id] ?? {})
        const moInitials = isMoveOut ? (initialsMap[section.id] ?? {}) : null

        const miLL = (miInitials as any).landlord_initials ?? ''
        const miTT = (miInitials as any).tenant_initials  ?? ''
        const moLL = (moInitials as any)?.landlord_initials ?? ''
        const moTT = (moInitials as any)?.tenant_initials  ?? ''

        // Initials footer row — aligned under their respective MOVE-IN / MOVE-OUT column groups
        doc.setFillColor(...SILVER); doc.rect(m, y, cw, 6, 'F')
        doc.setFont('helvetica', 'italic'); doc.setFontSize(6); doc.setTextColor(...MGRAY)
        doc.text(
          `Move-In Initials  Landlord: ${miLL || '___________'}  Tenant: ${miTT || '___________'}`,
          xItem + 1, y + 3.8
        )
        if (isMoveOut) {
          doc.text(
            `Move-Out Initials  Landlord: ${moLL || '___________'}  Tenant: ${moTT || '___________'}`,
            xMOCom + 1, y + 3.8
          )
        }
        y += 8
      }

      // ════════════════════════════════════════════════════════════════════
      // Keys & Smoke Alarms — flow inline, new page only if needed
      // ════════════════════════════════════════════════════════════════════
      if (y + 48 > ph - 14) { doc.addPage(); addHeader(); y = 32 }
      y = secLabel('Keys & Controls', y) + 3

      // Build rows — consolidate FOBs, parking/locker; skip blank optional rows
      const fobCodes = [inspection.fob1_code, inspection.fob2_code, inspection.fob3_code].filter(Boolean)
      const parkingStr = [
        inspection.parking_stall  ? `Stall: ${inspection.parking_stall}`   : '',
        inspection.parking_decal  ? `Decal: ${inspection.parking_decal}`   : '',
        inspection.locker_number  ? `Locker: ${inspection.locker_number}`  : '',
      ].filter(Boolean).join('  ')
      const keyRows: any[] = [
        ['Suite Keys',    String(inspection.suite_keys_given ?? 0), String(inspection.suite_keys_returned ?? 0), ''],
        ['Building Keys', String(inspection.building_keys_given ?? 0), String(inspection.building_keys_returned ?? 0), ''],
        ['Mailbox Keys',  String(inspection.mailbox_keys_given ?? 0), String(inspection.mailbox_keys_returned ?? 0), ''],
      ]
      if ((inspection.bike_room_given ?? 0) || (inspection.bike_room_returned ?? 0)) {
        keyRows.push(['Bike Room Key', String(inspection.bike_room_given ?? 0), String(inspection.bike_room_returned ?? 0), ''])
      }
      keyRows.push(['FOB(s)', '', '', fobCodes.length ? fobCodes.join(', ') : ''])
      keyRows.push(['Parking / Locker', '', '', parkingStr || ''])
      if (isMoveOut) {
        keyRows.push(['Keys Missing at Move-Out?', '', '', inspection.keys_missing_at_moveout ? 'YES' : 'No'])
      }

      autoTable(doc, {
        startY: y, margin: { left: m, right: m },
        head: [['Item', 'Given (Move-In)', 'Returned (Move-Out)', 'Notes']],
        body: keyRows,
        headStyles: { fillColor: PACIFIC, textColor: 255, fontSize: 7, fontStyle: 'bold' },
        bodyStyles: { fontSize: 7, cellPadding: 1.5 },
        alternateRowStyles: { fillColor: SILVER },
        columnStyles: { 0: { cellWidth: 50 }, 1: { cellWidth: 36 }, 2: { cellWidth: 36 } },
        theme: 'grid',
        didParseCell: (data: any) => {
          if (!isMoveOut && data.column.index === 2) {
            if (data.section === 'head') {
              data.cell.styles.fillColor = [80, 115, 118]
              data.cell.styles.textColor = [160, 185, 188]
            } else {
              data.cell.styles.fillColor = [242, 246, 246]
              data.cell.styles.textColor = [170, 185, 185]
              data.cell.styles.fontStyle = 'italic'
            }
          }
        },
      })

      y = (doc as any).lastAutoTable.finalY + 6

      // Smoke alarm
      doc.setFillColor(225, 245, 246); doc.setDrawColor(...CALYPSO)
      doc.roundedRect(m, y, cw, 12, 1, 1, 'FD')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...PACIFIC)
      doc.text('Smoke Alarm(s) Tested:', m + 3, y + 5)
      doc.setFont('helvetica', 'normal'); doc.setTextColor(40, 40, 40)
      doc.text(`Move-In: ${inspection.smoke_alarm_move_in ?? 'Functioning'}`, m + 52, y + 5)
      if (isMoveOut) doc.text(`Move-Out: ${inspection.smoke_alarm_move_out ?? 'Functioning'}`, m + 104, y + 5)
      if (inspection.smoke_alarm_comment) {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(7); doc.setTextColor(...MGRAY)
        doc.text(`Comment: ${inspection.smoke_alarm_comment}`, m + 3, y + 10)
      }
      y += inspection.smoke_alarm_comment ? 22 : 18

      // ════════════════════════════════════════════════════════════════════
      // Security Deposit Statement — shown on BOTH move-in and move-out
      // ════════════════════════════════════════════════════════════════════
      if (y > ph - 80) { doc.addPage(); addHeader(); y = 32 }
      y = secLabel('Security Deposit Statement', y) + 3

      if (deposit) {
        // Pass moveInMode=true on move-in reports so charges are greyed out
        y = drawDepositTable(y, !isMoveOut)
      } else {
        // No deposit record yet — show a blank shell with the deposit labels
        const DIM: [number, number, number] = [168, 180, 180]
        autoTable(doc, {
          startY: y, margin: { left: m, right: m },
          head: [[
            isMoveOut ? 'Charges to Tenant' : { content: 'Charges to Tenant', styles: { fillColor: [88, 118, 120], textColor: [170, 188, 190] } },
            isMoveOut ? 'Amount'            : { content: '(move-out)', styles: { fillColor: [88, 118, 120], textColor: [170, 188, 190], fontStyle: 'italic' } },
            'Deposits Received',
            'Amount',
          ]],
          body: [
            [
              isMoveOut ? 'Unpaid Rent / Late Fees' : { content: 'Unpaid Rent / Late Fees', styles: { textColor: DIM, fontStyle: 'italic' } },
              isMoveOut ? '' : { content: '—', styles: { textColor: DIM, halign: 'right' as const } },
              'Security Deposit', '',
            ],
            [
              isMoveOut ? 'Carpet / Window Cover Cleaning' : { content: 'Carpet / Window Cover Cleaning', styles: { textColor: DIM, fontStyle: 'italic' } },
              isMoveOut ? '' : { content: '—', styles: { textColor: DIM, halign: 'right' as const } },
              'Key Deposit', '',
            ],
            [
              isMoveOut ? 'Suite Cleaning' : { content: 'Suite Cleaning', styles: { textColor: DIM, fontStyle: 'italic' } },
              isMoveOut ? '' : { content: '—', styles: { textColor: DIM, halign: 'right' as const } },
              'Accrued Interest', '',
            ],
            [
              isMoveOut ? 'Other Charges' : { content: 'Other Charges', styles: { textColor: DIM, fontStyle: 'italic' } },
              isMoveOut ? '' : { content: '—', styles: { textColor: DIM, halign: 'right' as const } },
              'Other Deposit', '',
            ],
          ] as any,
          headStyles: { fillColor: PACIFIC, textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
          bodyStyles: { fontSize: 7.5 },
          columnStyles: { 1: { halign: 'right' }, 3: { halign: 'right' } },
          alternateRowStyles: { fillColor: SILVER },
          theme: 'grid',
        })
        y = (doc as any).lastAutoTable.finalY + 4
        doc.setFont('helvetica', 'italic'); doc.setFontSize(7); doc.setTextColor(...MGRAY)
        const note = isMoveOut
          ? '* Enter deposit amounts in the Deposit Statement tab before generating the final PDF.'
          : '* Enter security deposit received in the Deposit Statement tab to populate this section.'
        doc.text(note, m + 2, y + 3)
        y += 10
      }

      // ════════════════════════════════════════════════════════════════════
      // Signatures
      // ════════════════════════════════════════════════════════════════════
      if (y > ph - 80) { doc.addPage(); addHeader(); y = 32 }
      y = secLabel(`Part ${isMoveOut ? 'IV' : 'III'} - Signatures`, y) + 4

      const tenantNm = inspection.tenant_name ?? '___'
      const agrees   = inspection.tenant_agrees !== false
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60, 60, 60)

      // Agreement / disagreement — two RTB-style checkbox rows
      drawCB(m, y, agrees)
      const agreeLine = doc.splitTextToSize(`I, ${tenantNm}, agree that this report fairly represents the condition of the rental unit.`, cw - 8)
      doc.text(agreeLine, m + 7, y); y += Math.max(agreeLine.length * 4.5, 6) + 2

      drawCB(m, y, !agrees)
      const disagreeLine = doc.splitTextToSize(`I, ${tenantNm}, do not agree that this report fairly represents the condition of the rental unit for the following reasons:`, cw - 8)
      doc.text(disagreeLine, m + 7, y); y += Math.max(disagreeLine.length * 4.5, 6) + 2

      if (!agrees && inspection.tenant_disagreement_reason) {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(7); doc.setTextColor(100, 60, 60)
        const dls = doc.splitTextToSize(inspection.tenant_disagreement_reason, cw - 10)
        doc.text(dls, m + 10, y); y += dls.length * 4.5 + 2
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60, 60, 60)
      }
      y += 3

      // Forwarding address — highlighted teal box
      const structuredAddress = [
        inspection.tenant_forwarding_apt,
        inspection.tenant_forwarding_street,
        inspection.tenant_forwarding_city,
        inspection.tenant_forwarding_province,
        inspection.tenant_forwarding_postal,
      ].filter(Boolean).join(', ')
      const displayAddress = structuredAddress || inspection.forwarding_address || ''
      if (isMoveOut && displayAddress) {
        doc.setFillColor(225, 245, 246); doc.setDrawColor(...CALYPSO)
        doc.roundedRect(m, y, cw, 9, 1, 1, 'FD')
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...PACIFIC)
        doc.text('Forwarding Address:', m + 3, y + 6)
        doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 30, 30)
        const addrLines = doc.splitTextToSize(displayAddress, cw - 55)
        doc.text(addrLines[0], m + 46, y + 6)
        y += 13
      }

      // Move-out Part IV declarations — RTB form layout with YES / NO boxes on right
      if (isMoveOut) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60, 60, 60)
        const rightX = pw - m - 36

        const carpetText = 'I have given the landlord a copy of the receipt for professional carpet and/or window cover cleaning'
        const carpetLines = doc.splitTextToSize(carpetText, rightX - m - 4)
        doc.text(carpetLines, m, y + 4.5)
        drawYesNo(y + 4.5, inspection.move_out_carpet_receipt ?? false)
        y += Math.max(carpetLines.length * 4.5, 6) + 3

        const possText = 'I have removed all my personal possessions from the residential property'
        const possLines = doc.splitTextToSize(possText, rightX - m - 4)
        doc.text(possLines, m, y + 4.5)
        drawYesNo(y + 4.5, inspection.move_out_possessions_removed ?? false)
        y += Math.max(possLines.length * 4.5, 6) + 5
      }

      // Repairs at start of tenancy (move-in only)
      if (!isMoveOut && inspection.repairs_at_start) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...PACIFIC)
        doc.text('Repairs to be completed at start of tenancy:', m, y); y += 5
        doc.setFont('helvetica', 'normal'); doc.setTextColor(60, 60, 60)
        const repairLines = doc.splitTextToSize(inspection.repairs_at_start, cw)
        doc.text(repairLines, m + 2, y); y += repairLines.length * 4.5 + 4
      }

      const sigW = (cw - 10) / 2
      const sigH = 34   // signature box height
      const drawSig = (
        label: string,
        name: string,
        signedAt: string | null,
        sigData: string | null,
        x: number,
      ) => {
        doc.setFillColor(248, 250, 250); doc.setDrawColor(...CHALK)
        doc.roundedRect(x, y, sigW, sigH, 2, 2, 'FD')
        doc.setFillColor(...CALYPSO); doc.rect(x, y, sigW, 1.5, 'F')
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...PACIFIC)
        doc.text(label, x + 3, y + 7)
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 100, 100)
        doc.text(name, x + 3, y + 12)

        if (signedAt) {
          // Embed the drawn signature image (canvas was 500×120px → maintain 500:120 ratio)
          if (sigData) {
            try {
              const imgW = sigW - 6
              const imgH = imgW * (120 / 500)   // ≈ 20mm at typical sigW
              doc.addImage(sigData, 'PNG', x + 3, y + 14, imgW, imgH)
            } catch { /* skip image if data is malformed */ }
          }
          doc.setTextColor(...CALYPSO); doc.setFont('helvetica', 'bold'); doc.setFontSize(7)
          doc.text(`Signed: ${new Date(signedAt).toLocaleDateString('en-CA')}`, x + 3, y + sigH - 4)
        } else {
          doc.setTextColor(180, 180, 180); doc.setFontSize(7)
          doc.text('X ___________________________', x + 3, y + sigH - 12)
          doc.setFont('helvetica', 'normal'); doc.setTextColor(160, 160, 160)
          doc.text('Date: _______________', x + 3, y + sigH - 4)
        }
      }

      drawSig(
        'Tenant Signature',
        inspection.tenant_name ?? '',
        inspection.tenant_signed_at,
        inspection.tenant_signature_data ?? null,
        m,
      )
      drawSig(
        'Property Manager Signature',
        inspection.property_manager_name ?? '',
        inspection.landlord_signed_at,
        inspection.landlord_signature_data ?? null,
        m + sigW + 10,
      )
      y += sigH + 10

      doc.setFillColor(225, 245, 246); doc.setDrawColor(...CALYPSO)
      doc.roundedRect(m, y, cw, 11, 1, 1, 'FD')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...PACIFIC)
      doc.text(`Report locked and finalized on ${new Date().toLocaleDateString('en-CA')}`, m + 3, y + 7)

      // ════════════════════════════════════════════════════════════════════
      // Page numbers
      // ════════════════════════════════════════════════════════════════════
      const totalPages = (doc.internal as any).pages.length - 1
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i); addFooter(i, totalPages)
      }

      // ════════════════════════════════════════════════════════════════════
      // Upload to Supabase Storage & save URL
      // ════════════════════════════════════════════════════════════════════
      const blob = doc.output('blob')
      const fileName = `${inspectionId}/report-${Date.now()}.pdf`
      const { data: { user } } = await supabase.auth.getUser()
      let pdfUrl: string | null = null

      try {
        const { error: uploadError } = await supabase.storage
          .from('inspection-pdfs')
          .upload(fileName, blob, { contentType: 'application/pdf', upsert: true })
        if (!uploadError) {
          const { data: signed } = await supabase.storage
            .from('inspection-pdfs')
            .createSignedUrl(fileName, 60 * 60 * 24 * 7)
          pdfUrl = signed?.signedUrl ?? null
        }
      } catch (storageErr) {
        console.warn('Storage upload failed:', storageErr)
      }

      await supabase.from('inspections').update({
        locked: true,
        status: 'complete',
        pdf_generated_at: new Date().toISOString(),
        ...(pdfUrl ? { pdf_url: pdfUrl } : {}),
      }).eq('id', inspectionId)

      await supabase.from('audit_logs').insert({
        inspection_id: inspectionId,
        user_id: user?.id,
        action: 'report_locked',
        details: { pdf_generated: true },
      })

      // Trigger browser download
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const unitNum  = inspection.unit?.unit_number ?? ''
      const propName = inspection.unit?.property?.name ?? 'Property'
      const typeLabel = isMoveOut ? 'Move Out' : 'Move In'
      a.download = `Unit ${unitNum} - ${propName} - Condition Inspection Report (${typeLabel}).pdf`
      document.body.appendChild(a); a.click()
      document.body.removeChild(a); URL.revokeObjectURL(url)

      return true
    } catch (err: any) {
      console.error('PDF generation error:', err)
      setError(err.message ?? 'PDF generation failed')
      return null
    } finally {
      setGenerating(false)
    }
  }

  return { generateAndStore, generating, error }
}
