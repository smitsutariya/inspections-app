import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { Inspection, InspectionSection, DepositStatement, InspectionPhoto } from '@/types'

const NAVY       = [26, 39, 68]    as [number, number, number]
const ACCENT     = [200, 169, 110] as [number, number, number]
const LIGHT_GRAY = [245, 244, 240] as [number, number, number]
const MID_GRAY   = [156, 163, 175] as [number, number, number]
const WHITE      = [255, 255, 255] as [number, number, number]

const CODE_LABELS: Record<string, string> = {
  satisfactory: '✓',
  cleaning:     'C',
  damaged:      'D',
  painting:     'P',
  missing:      'M',
  wear_tear:    'W',
  stained:      'S',
}

// ── Shared helpers ────────────────────────────────────────────────────────────

function addHeader(doc: jsPDF, pageWidth: number) {
  doc.setFillColor(...NAVY)
  doc.rect(0, 0, pageWidth, 22, 'F')
  doc.setTextColor(...ACCENT)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('WARRINGTON', 14, 10)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(200, 200, 200)
  doc.text('RESIDENTIAL', 14, 15)
  doc.setTextColor(...WHITE)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text('CONDITION INSPECTION REPORT', pageWidth / 2, 13, { align: 'center' })
  doc.setTextColor(40, 40, 40)
}

function addFooter(doc: jsPDF, pageNum: number, totalPages: number, pageWidth: number, pageHeight: number) {
  doc.setFillColor(...LIGHT_GRAY)
  doc.rect(0, pageHeight - 12, pageWidth, 12, 'F')
  doc.setTextColor(...MID_GRAY)
  doc.setFontSize(7)
  doc.setFont('helvetica', 'normal')
  doc.text(`Page ${pageNum} of ${totalPages}`, 14, pageHeight - 4)
  doc.text('Warrington Residential — Condition Inspection Report', pageWidth / 2, pageHeight - 4, { align: 'center' })
  doc.text(new Date().toLocaleDateString('en-CA'), pageWidth - 14, pageHeight - 4, { align: 'right' })
}

function addSectionLabel(doc: jsPDF, label: string, y: number, pageWidth: number): number {
  doc.setFillColor(...NAVY)
  doc.setTextColor(...ACCENT)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.rect(14, y, pageWidth - 28, 6, 'F')
  doc.text(label.toUpperCase(), 17, y + 4.2)
  doc.setTextColor(40, 40, 40)
  return y + 6
}

// ── Two-column room section renderer ─────────────────────────────────────────

function renderRoomSection(
  doc: jsPDF,
  section: InspectionSection & { items?: any[] },
  x: number,
  colW: number,
  startY: number,
  isMoveOut: boolean,
  rowH: number
): number {
  let y = startY

  // Column widths within this half-page column
  const itemW    = isMoveOut ? 33 : 37
  const codeW    = isMoveOut ? 12 : 13
  const commentW = colW - itemW - (isMoveOut ? codeW * 2 : codeW) - 4

  // Section header
  doc.setFillColor(...LIGHT_GRAY)
  doc.setDrawColor(200, 200, 200)
  doc.rect(x, y, colW, 5.5, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(...NAVY)
  doc.text(section.name, x + 2, y + 3.8)
  y += 5.5

  // Column header strip
  doc.setFillColor(250, 250, 248)
  doc.rect(x, y, colW, 4, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(5.5)
  doc.setTextColor(...MID_GRAY)
  doc.text('ITEM', x + 2, y + 3)
  doc.text('NOTES', x + itemW + 2, y + 3)
  if (isMoveOut) {
    doc.text('IN',  x + itemW + commentW + 2,         y + 3)
    doc.text('OUT', x + itemW + commentW + codeW + 2, y + 3)
  } else {
    doc.text('CODE', x + itemW + commentW + 2, y + 3)
  }
  y += 4

  const items = section.items ?? []
  items.forEach((item: any, idx: number) => {
    const resp        = item.response
    const moveInCode  = resp?.move_in_code  ? CODE_LABELS[resp.move_in_code]  ?? '' : ''
    const moveOutCode = resp?.move_out_code ? CODE_LABELS[resp.move_out_code] ?? '' : ''
    const comment     = resp?.move_out_comment ?? resp?.move_in_comment ?? ''

    if (idx % 2 === 0) {
      doc.setFillColor(252, 252, 250)
      doc.rect(x, y, colW, rowH, 'F')
    }

    // Item name — clip to fit itemW at 7pt (~1.9mm/char)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(60, 60, 60)
    const maxItemChars = Math.floor(itemW / 1.9)
    const itemName = item.name.length > maxItemChars ? item.name.slice(0, maxItemChars - 1) + '…' : item.name
    doc.text(itemName, x + 2, y + 3.5)

    // Comment — clip to fit commentW
    if (comment) {
      const maxCommentChars = Math.floor(commentW / 1.7)
      const clipped = comment.length > maxCommentChars ? comment.slice(0, maxCommentChars - 1) + '…' : comment
      doc.setTextColor(100, 100, 100)
      doc.setFontSize(6.5)
      doc.text(clipped, x + itemW + 2, y + 3.5)
    }

    // Move-in code badge
    if (moveInCode) {
      const cx = x + itemW + commentW + 3
      doc.setFillColor(...(isMoveOut ? [230, 240, 255] as [number,number,number] : [220, 245, 230] as [number,number,number]))
      doc.roundedRect(cx, y + 0.5, 9, 4, 1, 1, 'F')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(6.5)
      doc.setTextColor(...(isMoveOut ? [24, 95, 165] as [number,number,number] : [15, 110, 86] as [number,number,number]))
      doc.text(moveInCode, cx + 4.5, y + 3.5, { align: 'center' })
    }

    // Move-out code badge
    if (isMoveOut && moveOutCode) {
      const cx          = x + itemW + commentW + codeW + 3
      const isDamaged   = resp?.move_out_code === 'damaged'
      doc.setFillColor(...(isDamaged ? [255, 220, 220] as [number,number,number] : [255, 245, 220] as [number,number,number]))
      doc.roundedRect(cx, y + 0.5, 9, 4, 1, 1, 'F')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(6.5)
      doc.setTextColor(...(isDamaged ? [180, 30, 30] as [number,number,number] : [180, 120, 20] as [number,number,number]))
      doc.text(moveOutCode, cx + 4.5, y + 3.5, { align: 'center' })
    }

    doc.setDrawColor(235, 235, 235)
    doc.line(x, y + rowH, x + colW, y + rowH)
    doc.setTextColor(40, 40, 40)
    y += rowH
  })

  return y + 2  // 2mm gap below section
}

function calcSectionH(section: InspectionSection & { items?: any[] }, rowH: number): number {
  return 5.5 + 4 + (section.items?.length ?? 0) * rowH + 2
}

// ── Main export ───────────────────────────────────────────────────────────────

export async function generateInspectionPDF(
  inspection: Inspection & { unit?: any },
  sections: (InspectionSection & { items?: any[] })[],
  photos: InspectionPhoto[],
  deposit: DepositStatement | null
): Promise<Blob> {
  const doc          = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
  const pageWidth    = doc.internal.pageSize.getWidth()   // 215.9 mm
  const pageHeight   = doc.internal.pageSize.getHeight()  // 279.4 mm
  const margin       = 14
  const contentWidth = pageWidth - margin * 2             // ~187.9 mm
  const isMoveOut    = inspection.type === 'move_out'
  const usableBottom = pageHeight - 14                    // stay above footer

  // ── PAGE 1: Important Notice (compact) ─────────────────────────────────────
  addHeader(doc, pageWidth)
  let y = 30

  // Notice box — sized to actual content (~44 mm) not fixed 72 mm
  const noticeBoxH = 44
  doc.setFillColor(255, 245, 225)
  doc.setDrawColor(200, 169, 110)
  doc.roundedRect(margin, y, contentWidth, noticeBoxH, 2, 2, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(...NAVY)
  doc.text('IMPORTANT:', margin + 4, y + 7)

  const importantText = [
    'Failure by the landlord to offer and participate in a condition inspection and give a copy of the inspection report to the tenant will result in the landlord losing right to claim against the tenant\'s Security Deposit and/or Pet Damage Deposit.',
    '',
    'Failure by the tenant to participate in a condition inspection will result in the tenant forfeiting the Security Deposit and/or Pet Damage Deposit to the landlord.',
  ]
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(60, 60, 60)
  let noteY = y + 13
  importantText.forEach(line => {
    if (!line) { noteY += 2; return }
    const wrapped = doc.splitTextToSize(line, contentWidth - 8)
    doc.text(wrapped, margin + 4, noteY)
    noteY += wrapped.length * 3.8 + 1
  })

  // Numbered notices in 2 side-by-side columns
  y += noticeBoxH + 4
  const notices = [
    '1. This report must be completed and signed by the landlord and the tenant at the beginning and end of the tenancy.',
    '2. Both the landlord and the tenant must sign the report on move-in and again on move-out.',
    '3. A copy of the move-in report must be given to the tenant within 7 days following the inspection.',
    '4. A copy of the move-out report must be given to the tenant within 15 days after the later of: (a) the date the inspection was complete, and (b) the date the landlord received the tenant\'s forwarding address in writing.',
  ]
  const halfW        = (contentWidth - 6) / 2
  const noticeStartY = y
  let maxNoticeH     = 0

  // Left column: notices 1 & 2
  let nY = noticeStartY
  ;[notices[0], notices[1]].forEach(notice => {
    const wn = doc.splitTextToSize(notice, halfW)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(60, 60, 60)
    doc.text(wn, margin, nY)
    nY += wn.length * 3.8 + 2
  })
  maxNoticeH = Math.max(maxNoticeH, nY - noticeStartY)

  // Right column: notices 3 & 4
  nY = noticeStartY
  ;[notices[2], notices[3]].forEach(notice => {
    const wn = doc.splitTextToSize(notice, halfW)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(60, 60, 60)
    doc.text(wn, margin + halfW + 6, nY)
    nY += wn.length * 3.8 + 2
  })
  maxNoticeH = Math.max(maxNoticeH, nY - noticeStartY)

  y += maxNoticeH + 4

  // ── Part I — Tenancy Information (2-column grid, ~28 mm vs 70 mm) ──────────
  y = addSectionLabel(doc, 'Part I — Tenancy Information', y, pageWidth)
  y += 3

  const property  = inspection.unit?.property
  const infoRows  = [
    ['Tenant(s)',            inspection.tenant_name ?? ''],
    ['Landlord',             property?.landlord_name ?? 'Warrington Residential'],
    ['Landlord Address',     property?.landlord_address ?? ''],
    ['Rental Unit',          `Unit ${inspection.unit?.unit_number}, ${property?.address}, ${property?.city}, ${property?.province}`],
    ['Possession Date',      inspection.possession_date ?? ''],
    ['Move-In Date',         inspection.inspection_date ?? ''],
    ['End of Tenancy',       inspection.end_of_tenancy_date ?? ''],
    ['Move-Out Date',        isMoveOut ? (inspection.inspection_date ?? '') : ''],
    ['Res. Mgr / Inspecting', inspection.resident_manager_name ?? ''],
    ['Property Manager',     inspection.property_manager_name ?? ''],
  ]

  const infoColW  = (contentWidth - 6) / 2
  const infoRowH  = 5.5
  const leftRows  = infoRows.slice(0, 5)
  const rightRows = infoRows.slice(5)

  ;[leftRows, rightRows].forEach((rows, colIdx) => {
    const cx = margin + colIdx * (infoColW + 6)
    rows.forEach(([label, value], rowIdx) => {
      const ry = y + rowIdx * infoRowH
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(6.5)
      doc.setTextColor(...NAVY)
      doc.text(label + ':', cx, ry + 3.5)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7)
      doc.setTextColor(40, 40, 40)
      // Fit value into remaining column width
      const valW  = infoColW - 32
      const split = doc.splitTextToSize(String(value), valW)
      doc.text(split[0] + (split.length > 1 ? '…' : ''), cx + 32, ry + 3.5)
      doc.setDrawColor(225, 225, 225)
      doc.line(cx, ry + infoRowH, cx + infoColW, ry + infoRowH)
    })
  })

  y += 5 * infoRowH + 5

  // ── Part II — Living Areas (continues on same page if room, else new page) ─
  if (y + 40 > usableBottom) {
    doc.addPage()
    addHeader(doc, pageWidth)
    y = 30
  } else {
    y += 2
  }

  y = addSectionLabel(doc, 'Part II — Living Areas Condition', y, pageWidth)
  y += 3

  // Compact legend (no pipe separators, tighter font)
  doc.setFillColor(240, 240, 235)
  doc.rect(margin, y, contentWidth, 6, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.5)
  doc.setTextColor(...NAVY)
  doc.text(
    '✓ Satisfactory   C Cleaning   D Damaged   P Painting   M Missing   W Wear & Tear   S Stained',
    margin + 2, y + 4
  )
  y += 9

  // ── Two-column room sections (greedy bin-packing) ───────────────────────────
  const rowH   = 5
  const colGap = 5
  const colW   = (contentWidth - colGap) / 2   // ~91 mm per column
  const colXs: [number, number] = [margin, margin + colW + colGap]

  // Only render sections that have at least one filled response
  const activeSections = sections.filter(s => {
    const items = s.items ?? []
    return items.length > 0 && items.some(item => {
      const r = item.response
      return r && (r.move_in_code || r.move_out_code || r.move_in_comment || r.move_out_comment)
    })
  })

  const colY: [number, number] = [y, y]

  for (const section of activeSections) {
    const h = calcSectionH(section, rowH)

    // Pick the column with the lower current Y (balance columns)
    let col: 0 | 1 = colY[0] <= colY[1] ? 0 : 1

    // If it doesn't fit in the chosen column, try the other
    if (colY[col] + h > usableBottom) {
      const other: 0 | 1 = col === 0 ? 1 : 0
      if (colY[other] + h > usableBottom) {
        // Both full — start a new page and reset both columns
        doc.addPage()
        addHeader(doc, pageWidth)
        colY[0] = 30
        colY[1] = 30
        col = 0
      } else {
        col = other
      }
    }

    colY[col] = renderRoomSection(doc, section, colXs[col], colW, colY[col], isMoveOut, rowH)
  }

  y = Math.max(colY[0], colY[1]) + 3

  // Single consolidated initials block at end of Part II
  if (y + 12 > usableBottom) {
    doc.addPage()
    addHeader(doc, pageWidth)
    y = 30
  }
  const initialsH = isMoveOut ? 9 : 7
  doc.setFillColor(245, 244, 240)
  doc.setDrawColor(210, 210, 210)
  doc.rect(margin, y, contentWidth, initialsH, 'FD')
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(7)
  doc.setTextColor(...MID_GRAY)
  if (isMoveOut) {
    doc.text('Move-In Initials — Landlord: _____________  Tenant: _____________',  margin + 2, y + 3.5)
    doc.text('Move-Out Initials — Landlord: _____________  Tenant: _____________', margin + 2, y + 7)
  } else {
    doc.text('Initials — Landlord: _____________  Tenant: _____________', margin + 2, y + 4.5)
  }
  y += initialsH + 5

  // ── Keys & Controls (flow inline, new page only if truly needed) ────────────
  if (y + 65 > usableBottom) {
    doc.addPage()
    addHeader(doc, pageWidth)
    y = 30
  }

  y = addSectionLabel(doc, 'Keys & Controls', y, pageWidth)
  y += 3

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Item', '# Move-In', '# Move-Out', 'Notes']],
    body: [
      ['Suite Keys',              String(inspection.suite_keys_given ?? ''),    String(inspection.suite_keys_returned ?? ''),    ''],
      ['Building Keys',           String(inspection.building_keys_given ?? ''), String(inspection.building_keys_returned ?? ''), ''],
      ['Mailbox Keys',            String(inspection.mailbox_keys_given ?? ''),  String(inspection.mailbox_keys_returned ?? ''),  ''],
      ['FOB #1',                  '', '', inspection.fob1_code ?? ''],
      ['FOB #2',                  '', '', inspection.fob2_code ?? ''],
      ['Parking Stall / Decal',   inspection.parking_stall ?? '', inspection.parking_decal ?? '', ''],
      ['Locker #',                inspection.locker_number ?? '', '', ''],
      ['Keys Missing at Move-Out?', '', '', inspection.keys_missing_at_moveout ? 'YES' : 'No'],
    ],
    headStyles:         { fillColor: NAVY, textColor: 255, fontSize: 7, fontStyle: 'bold' },
    bodyStyles:         { fontSize: 7, cellPadding: 1.5 },
    alternateRowStyles: { fillColor: [252, 252, 250] },
    theme: 'grid',
  })

  y = (doc as any).lastAutoTable.finalY + 4

  // ── Smoke Alarms (compact single bar) ──────────────────────────────────────
  doc.setFillColor(255, 245, 225)
  doc.setDrawColor(200, 169, 110)
  doc.roundedRect(margin, y, contentWidth, 8, 1, 1, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(...NAVY)
  doc.text('Smoke Alarm(s) Tested:', margin + 3, y + 5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(60, 60, 60)
  doc.text(`Move-In: ${inspection.smoke_alarm_move_in ?? 'Functioning'}`, margin + 50, y + 5)
  if (isMoveOut) {
    doc.text(`Move-Out: ${inspection.smoke_alarm_move_out ?? 'Functioning'}`, margin + 110, y + 5)
  }
  y += 12

  // ── Deposit Statement + Signatures (same page if they fit, else new page) ──
  const depositH = isMoveOut && deposit ? 90 : 0
  const sigPageH = depositH + 70
  if (y + sigPageH > usableBottom) {
    doc.addPage()
    addHeader(doc, pageWidth)
    y = 30
  }

  if (isMoveOut && deposit) {
    y = addSectionLabel(doc, 'Security Deposit Statement', y, pageWidth)
    y += 3

    const fmt = (n: number) => `$${Number(n ?? 0).toFixed(2)}`
    const totalCharges  = ['unpaid_rent','liquidated_damages','carpet_cleaning','window_cover_cleaning','suite_cleaning','painting','repair_replacement','key_fob_replacement','pet_damage','other_charges']
      .reduce((s, k) => s + Number((deposit as any)[k] ?? 0), 0)
    const totalDeposits = ['security_deposit','key_deposit','accrued_interest','other_deposit']
      .reduce((s, k) => s + Number((deposit as any)[k] ?? 0), 0)
    const balance = totalDeposits - totalCharges

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Charges to Tenant', 'Amount', 'Deposits Received', 'Amount']],
      body: [
        ['Unpaid Rent / Late Fees',     fmt(deposit.unpaid_rent),          'Security Deposit', fmt(deposit.security_deposit)],
        ['Liquidated Damages',          fmt(deposit.liquidated_damages),    'Key Deposit',      fmt(deposit.key_deposit)],
        ['Carpet Cleaning',             fmt(deposit.carpet_cleaning),       'Accrued Interest', fmt(deposit.accrued_interest)],
        ['Window Cover Cleaning',       fmt(deposit.window_cover_cleaning), 'Other',            fmt(deposit.other_deposit)],
        ['Suite Cleaning',              fmt(deposit.suite_cleaning),        '', ''],
        ['Painting',                    fmt(deposit.painting),              '', ''],
        ['Repair / Replacement',        fmt(deposit.repair_replacement),    '', ''],
        ['Key/FOB Replacement',         fmt(deposit.key_fob_replacement),   '', ''],
        ['Pet Damage',                  fmt(deposit.pet_damage),            '', ''],
        ['Other Charges',               fmt(deposit.other_charges),         '', ''],
        [
          { content: 'A. Total Charges',  styles: { fontStyle: 'bold', fillColor: LIGHT_GRAY } },
          { content: fmt(totalCharges),   styles: { fontStyle: 'bold', fillColor: LIGHT_GRAY, halign: 'right' as const } },
          { content: 'B. Total Deposits', styles: { fontStyle: 'bold', fillColor: LIGHT_GRAY } },
          { content: fmt(totalDeposits),  styles: { fontStyle: 'bold', fillColor: LIGHT_GRAY, halign: 'right' as const } },
        ],
      ],
      headStyles:   { fillColor: NAVY, textColor: 255, fontSize: 7, fontStyle: 'bold' },
      bodyStyles:   { fontSize: 7, cellPadding: 1.5 },
      columnStyles: { 1: { halign: 'right' }, 3: { halign: 'right' } },
      theme: 'grid',
    })

    y = (doc as any).lastAutoTable.finalY + 3

    // Balance summary bar
    doc.setFillColor(...NAVY)
    doc.roundedRect(margin, y, contentWidth, 11, 2, 2, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(...ACCENT)
    doc.text(balance >= 0 ? 'Refund Due to Tenant:' : 'Amount Owing to Landlord:', margin + 4, y + 7.5)
    doc.setTextColor(...(balance >= 0 ? [159, 225, 203] as [number,number,number] : [240, 149, 149] as [number,number,number]))
    doc.text(`$${Math.abs(balance).toFixed(2)}`, pageWidth - margin - 4, y + 7.5, { align: 'right' })
    y += 15
  }

  // ── Part III / IV — Signatures ──────────────────────────────────────────────
  y = addSectionLabel(
    doc,
    `Part ${isMoveOut ? 'IV' : 'III'} — ${isMoveOut ? 'End' : 'Start'} of Tenancy, Move-${isMoveOut ? 'Out' : 'In'} Inspection`,
    y, pageWidth
  )
  y += 4

  const agreement = inspection.tenant_agrees !== false
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(60, 60, 60)
  const agreeText = agreement
    ? `[✓] ${inspection.tenant_name ?? '_______'}, agree that this report fairly represents the condition of the rental unit.`
    : `[✗] ${inspection.tenant_name ?? '_______'}, do NOT agree that this report fairly represents the condition of the rental unit.`
  const wrapped = doc.splitTextToSize(agreeText, contentWidth)
  doc.text(wrapped, margin, y)
  y += wrapped.length * 4.5 + 2

  if (!agreement && inspection.tenant_disagreement_reason) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(7)
    doc.setTextColor(120, 60, 60)
    const dw = doc.splitTextToSize(`Reason: ${inspection.tenant_disagreement_reason}`, contentWidth)
    doc.text(dw, margin, y)
    y += dw.length * 4 + 2
  }

  if (isMoveOut && inspection.forwarding_address) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(60, 60, 60)
    doc.text(`Forwarding Address: ${inspection.forwarding_address}`, margin, y)
    y += 6
  }

  // Signature blocks
  const sigBlockW = (contentWidth - 10) / 2
  const sigBoxH   = 26
  y += 3

  const drawSigBlock = (
    label: string, name: string,
    signedAt: string | undefined, sigData: string | undefined,
    bx: number, by: number
  ) => {
    doc.setFillColor(250, 250, 248)
    doc.setDrawColor(200, 200, 200)
    doc.roundedRect(bx, by, sigBlockW, sigBoxH, 2, 2, 'FD')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7)
    doc.setTextColor(...NAVY)
    doc.text(label, bx + 3, by + 6)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(100, 100, 100)
    doc.text(name, bx + 3, by + 11)
    if (signedAt) {
      doc.setTextColor(14, 124, 107)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7)
      doc.text(`✓ Signed ${new Date(signedAt).toLocaleDateString('en-CA')}`, bx + 3, by + 18)
    } else {
      doc.setTextColor(180, 180, 180)
      doc.setFontSize(7)
      doc.text('X ______________________________', bx + 3, by + 20)
    }
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(160, 160, 160)
    doc.text('Date: _________________', bx + 3, by + sigBoxH - 3)
  }

  drawSigBlock('Tenant Signature',        inspection.tenant_name ?? '',          inspection.tenant_signed_at,   inspection.tenant_signature_data,   margin,                    y)
  drawSigBlock('Landlord / PM Signature', inspection.property_manager_name ?? '', inspection.landlord_signed_at, inspection.landlord_signature_data, margin + sigBlockW + 10, y)
  y += sigBoxH + 6

  if (inspection.tenant_signature_data && inspection.tenant_signed_at) {
    try {
      doc.addImage(inspection.tenant_signature_data, 'PNG', margin + 2, y - sigBoxH - 2, 50, 14)
    } catch {}
  }

  // ── Photo pages (6 per page — 2 × 3 grid) ──────────────────────────────────
  if (photos.length > 0) {
    const photosPerPage = 6
    const pages         = Math.ceil(photos.length / photosPerPage)

    for (let p = 0; p < pages; p++) {
      doc.addPage()
      addHeader(doc, pageWidth)
      let py = 30

      py = addSectionLabel(doc, `Photo Documentation — Page ${p + 1} of ${pages}`, py, pageWidth)
      py += 3

      const pagePhotos = photos.slice(p * photosPerPage, (p + 1) * photosPerPage)
      const photoW     = (contentWidth - 5) / 2
      const photoH     = 60   // 3 rows comfortably fit in usable height
      const photoRowH  = photoH + 12  // 12 mm for label

      pagePhotos.forEach((photo, i) => {
        const col    = i % 2
        const row    = Math.floor(i / 2)
        const px     = margin + col * (photoW + 5)
        const photoY = py + row * photoRowH

        doc.setFillColor(...LIGHT_GRAY)
        doc.setDrawColor(200, 200, 200)
        doc.roundedRect(px, photoY, photoW, photoH, 2, 2, 'FD')

        if (photo.url) {
          try {
            doc.addImage(photo.url, 'JPEG', px + 1, photoY + 1, photoW - 2, photoH - 8)
          } catch {
            doc.setFont('helvetica', 'normal')
            doc.setFontSize(7)
            doc.setTextColor(...MID_GRAY)
            doc.text('[Photo]', px + photoW / 2, photoY + photoH / 2, { align: 'center' })
          }
        }

        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7)
        doc.setTextColor(...NAVY)
        doc.text(photo.label ?? photo.item_name ?? 'Photo', px + 1, photoY + photoH + 4)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(6.5)
        doc.setTextColor(...MID_GRAY)
        doc.text(photo.section_name ?? '', px + 1, photoY + photoH + 8)
        doc.text(new Date(photo.created_at).toLocaleString('en-CA'), px + photoW - 1, photoY + photoH + 8, { align: 'right' })
      })
    }
  }

  // ── Page numbers ────────────────────────────────────────────────────────────
  const totalPages = doc.internal.pages.length - 1
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i)
    addFooter(doc, i, totalPages, pageWidth, pageHeight)
  }

  return doc.output('blob')
}
