'use client'
import { useState, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Info } from 'lucide-react'

const CHARGES = [
  { key: 'unpaid_rent',           label: 'Unpaid Rent / Late Fees'      },
  { key: 'liquidated_damages',    label: 'Liquidated Damages'           },
  { key: 'carpet_cleaning',       label: 'Carpet Cleaning'              },
  { key: 'window_cover_cleaning', label: 'Window Cover Cleaning'        },
  { key: 'suite_cleaning',        label: 'Suite Cleaning'               },
  { key: 'painting',              label: 'Painting'                     },
  { key: 'repair_replacement',    label: 'Repair / Replacement'         },
  { key: 'key_fob_replacement',   label: 'Key / FOB / Remote Replacement'},
  { key: 'pet_damage',            label: 'Pet Damage'                   },
  { key: 'other_charges',         label: 'Other Charges'                },
]

const DEPOSITS = [
  { key: 'security_deposit', label: 'Security Deposit'  },
  { key: 'key_deposit',      label: 'Key Deposit'       },
  { key: 'accrued_interest', label: 'Accrued Interest'  },
  { key: 'other_deposit',    label: 'Other Deposit'     },
]

interface Props {
  inspectionId: string
  initialDeposit: any
  moveInDeposit?: any        // deposit from linked move-in inspection
  isLocked: boolean
  tenantName?: string
  isMoveOut?: boolean
}

export default function DepositCalculator({
  inspectionId, initialDeposit, moveInDeposit, isLocked, tenantName, isMoveOut,
}: Props) {
  const supabase = createClient()
  const [saved, setSaved] = useState(false)

  const emptyDeposit = Object.fromEntries(
    [...CHARGES, ...DEPOSITS].map(f => [f.key, 0])
  )

  // Seed from move-in deposit if no current deposit exists yet
  const seedDeposit = initialDeposit ?? moveInDeposit ?? {}

  const [values, setValues] = useState<Record<string, number>>(
    { ...emptyDeposit, ...seedDeposit }
  )
  const [suiteClearningHours, setSuiteCleaningHours] = useState<number>(
    seedDeposit.suite_cleaning_hours ?? 0
  )
  const [forfeitChecked, setForfeitChecked] = useState(seedDeposit.tenant_forfeit_checked ?? false)
  const [forfeitAmount, setForfeitAmount] = useState<number>(seedDeposit.tenant_forfeit_amount ?? 0)
  const [forfeitNote, setForfeitNote] = useState(seedDeposit.tenant_forfeit_note ?? '')
  const [overageChecked, setOverageChecked] = useState(seedDeposit.tenant_overage_checked ?? false)
  const [overageAmount, setOverageAmount] = useState<number>(seedDeposit.tenant_overage_amount ?? 0)

  // If move-in deposit arrives after initial render, seed deposit values once
  useEffect(() => {
    if (!initialDeposit && moveInDeposit) {
      setValues(v => ({ ...v, ...moveInDeposit }))
    }
  }, [moveInDeposit])

  const totalCharges  = CHARGES.reduce((s, f)  => s + (values[f.key]  ?? 0), 0)
  const totalDeposits = DEPOSITS.reduce((s, f) => s + (values[f.key] ?? 0), 0)
  const balance       = totalDeposits - totalCharges
  const dueToTenant   = balance > 0
  const fmt = (n: number) =>
    new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n)

  // Auto-populate forfeit amount with the total charges (Balance Due to Landlord).
  // Re-syncs whenever charges change; the user can still manually edit the field
  // and the value stays until the next charge update.
  const prevTotalChargesRef = useRef<number | null>(null)
  useEffect(() => {
    if (isLocked) return
    if (prevTotalChargesRef.current !== totalCharges) {
      prevTotalChargesRef.current = totalCharges
      setForfeitAmount(totalCharges)
      setSaved(false)
    }
  }, [totalCharges, isLocked])

  const update = (key: string, val: string) => {
    setValues(v => ({ ...v, [key]: parseFloat(val) || 0 }))
    setSaved(false)
  }

  const handleSave = async () => {
    await supabase
      .from('deposit_statements')
      .upsert({
        inspection_id: inspectionId,
        ...values,
        suite_cleaning_hours:  suiteClearningHours,
        tenant_forfeit_checked: forfeitChecked,
        tenant_forfeit_amount:  forfeitAmount,
        tenant_forfeit_note:    forfeitNote,
        tenant_overage_checked: overageChecked,
        tenant_overage_amount:  overageAmount,
      }, { onConflict: 'inspection_id' })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="max-w-3xl">
      {/* Move-in deposit banner */}
      {moveInDeposit && (
        <div
          className="flex items-start gap-3 px-4 py-3 rounded-xl mb-4 text-xs"
          style={{ background: '#e0f5f6', border: '1px solid rgba(0,162,175,0.25)', color: '#1B5B5F' }}
        >
          <Info size={14} className="flex-shrink-0 mt-0.5" style={{ color: '#00A2AF' }} />
          <div>
            <span className="font-medium">Move-in deposit information prefilled.</span>
            {' '}Security deposit of <strong>{fmt(moveInDeposit.security_deposit ?? 0)}</strong> was
            recorded at move-in. Add any charges and adjust deposits as needed for the move-out settlement.
          </div>
        </div>
      )}

      <div className="card mb-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-medium" style={{ color: '#123C3F', fontFamily: 'Lora, serif' }}>
            Security Deposit Statement
          </h2>
          {!isLocked && (
            <button onClick={handleSave}
              className="text-xs px-3 py-1.5 rounded-md font-medium transition-colors"
              style={{ background: '#00A2AF', color: '#fff' }}
            >
              {saved ? 'Saved!' : 'Save Statement'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-8">
          {/* Charges */}
          <div>
            <div
              className="text-xs font-semibold uppercase tracking-wide mb-3"
              style={{ color: '#4d7073' }}
            >
              A. Charges to Tenant
            </div>
            <div className="space-y-2">
              {CHARGES.map(({ key, label }) => (
                <div key={key} className="flex items-center gap-3">
                  <span className="flex-1 text-sm" style={{ color: '#123C3F' }}>{label}</span>
                  {/* Suite Cleaning: show Hours sub-field */}
                  {key === 'suite_cleaning' && (
                    <div className="flex items-center gap-1">
                      <input
                        type="number" min="0" step="0.5"
                        disabled={isLocked}
                        value={suiteClearningHours || ''}
                        onChange={e => setSuiteCleaningHours(parseFloat(e.target.value) || 0)}
                        className="input w-16 text-right text-xs disabled:bg-gray-50"
                        placeholder="hrs"
                        title="Hours"
                      />
                      <span className="text-xs" style={{ color: '#4d7073' }}>hrs</span>
                    </div>
                  )}
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs" style={{ color: '#4d7073' }}>$</span>
                    <input
                      type="number" min="0" step="0.01"
                      disabled={isLocked}
                      value={values[key] || ''}
                      onChange={e => update(key, e.target.value)}
                      className="input w-28 pl-6 text-right text-sm disabled:bg-gray-50"
                      placeholder="0.00"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div
              className="mt-4 pt-3 flex justify-between items-center px-3 py-2 rounded-lg"
              style={{ borderTop: '1px solid rgba(18,60,63,0.1)', background: '#f4f6f6' }}
            >
              <span className="text-sm font-medium" style={{ color: '#123C3F' }}>A. Balance Due to Landlord</span>
              <span style={{ fontFamily: 'Lora, serif', fontSize: 17, color: '#123C3F' }}>{fmt(totalCharges)}</span>
            </div>
          </div>

          {/* Deposits */}
          <div>
            <div
              className="text-xs font-semibold uppercase tracking-wide mb-3"
              style={{ color: '#4d7073' }}
            >
              B. Deposits Received from Tenant
              {moveInDeposit && (
                <span
                  className="ml-2 normal-case font-normal px-1.5 py-0.5 rounded text-[10px]"
                  style={{ background: '#cef4f6', color: '#1B5B5F' }}
                >
                  prefilled from move-in
                </span>
              )}
            </div>
            <div className="space-y-2">
              {DEPOSITS.map(({ key, label }) => (
                <div key={key} className="flex items-center gap-3">
                  <span className="flex-1 text-sm" style={{ color: '#123C3F' }}>{label}</span>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs" style={{ color: '#4d7073' }}>$</span>
                    <input
                      type="number" min="0" step="0.01"
                      disabled={isLocked}
                      value={values[key] || ''}
                      onChange={e => update(key, e.target.value)}
                      className={`input w-28 pl-6 text-right text-sm disabled:bg-gray-50 ${
                        moveInDeposit && !initialDeposit && values[key]
                          ? 'border-calypso bg-teal-light/30'
                          : ''
                      }`}
                      style={
                        moveInDeposit && !initialDeposit && values[key]
                          ? { borderColor: '#00A2AF', background: '#f0fbfc' }
                          : {}
                      }
                      placeholder="0.00"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div
              className="mt-4 pt-3 flex justify-between items-center px-3 py-2 rounded-lg"
              style={{ borderTop: '1px solid rgba(18,60,63,0.1)', background: '#f4f6f6' }}
            >
              <span className="text-sm font-medium" style={{ color: '#123C3F' }}>B. Total Deposits</span>
              <span style={{ fontFamily: 'Lora, serif', fontSize: 17, color: '#123C3F' }}>{fmt(totalDeposits)}</span>
            </div>
          </div>
        </div>

        {/* Balance */}
        <div className="mt-5 rounded-xl p-5" style={{ background: '#123C3F' }}>
          <div className="text-xs uppercase tracking-widest mb-1" style={{ color: 'rgba(255,255,255,0.4)' }}>
            Net Balance (B − A)
          </div>
          <div style={{ fontFamily: 'Lora, serif', fontSize: 32, color: '#00A2AF' }}>
            {fmt(Math.abs(balance))}
          </div>
          <div
            className="text-sm mt-1"
            style={{ color: dueToTenant ? '#9fe1cb' : '#f09595' }}
          >
            {dueToTenant ? 'Refund due to tenant' : 'Amount owed to landlord (beyond deposit)'}
          </div>
        </div>

        {/* Tenant consent + forfeit/overage declarations — move-out only */}
        {isMoveOut && <div
          className="mt-4 p-4 rounded-lg text-xs space-y-3"
          style={{ background: '#f4f6f6', border: '1px solid rgba(18,60,63,0.08)', color: '#4d7073' }}
        >
          <p>
            I agree with the amounts noted above and authorize deduction of the Balance Due to Landlord from
            my Security Deposit and/or Other Deposit(s). If the total amount owing to the Landlord exceeds
            my deposit(s), I agree to pay the Landlord the excess amount.
          </p>
          {tenantName && (
            <p>Tenant: <strong style={{ color: '#123C3F' }}>{tenantName}</strong></p>
          )}

          {/* Forfeit declaration */}
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 flex-shrink-0"
              disabled={isLocked}
              checked={forfeitChecked}
              onChange={e => { setForfeitChecked(e.target.checked); setSaved(false) }}
            />
            <span>
              I,&nbsp;<strong style={{ color: '#123C3F' }}>{tenantName ?? '___'}</strong>,&nbsp;
              agree to forfeit from my security deposit the amount of&nbsp;
              <span className="inline-flex items-center gap-0.5">$
                <input
                  type="number" min="0" step="0.01"
                  disabled={isLocked}
                  value={forfeitAmount || ''}
                  onChange={e => { setForfeitAmount(parseFloat(e.target.value) || 0); setSaved(false) }}
                  className="input w-20 text-right text-xs py-0.5 disabled:bg-transparent"
                  placeholder="0.00"
                />
              </span>
              &nbsp;for suite damages / cleaning / other.
            </span>
          </label>

          {/* Overage declaration */}
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 flex-shrink-0"
              disabled={isLocked}
              checked={overageChecked}
              onChange={e => { setOverageChecked(e.target.checked); setSaved(false) }}
            />
            <span>
              I agree to pay the sum of&nbsp;
              <span className="inline-flex items-center gap-0.5">$
                <input
                  type="number" min="0" step="0.01"
                  disabled={isLocked}
                  value={overageAmount || ''}
                  onChange={e => { setOverageAmount(parseFloat(e.target.value) || 0); setSaved(false) }}
                  className="input w-20 text-right text-xs py-0.5 disabled:bg-transparent"
                  placeholder="0.00"
                />
              </span>
              &nbsp;in addition to my security deposit(s) for the balance owing to the Landlord.
            </span>
          </label>
        </div>}
      </div>
    </div>
  )
}
