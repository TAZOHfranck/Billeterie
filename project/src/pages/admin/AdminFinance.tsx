import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Coins, Loader2, Plus, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { FinanceFlow, FinanceTransaction } from '../../types'

type Period = '30' | '90' | '365' | 'all'
type FinanceRecord = FinanceTransaction & { source: 'ticket' | 'manual' }

interface TicketRequestRecord {
  id: string
  ticket_id: string | null
  payment_mode: 'full' | 'installment'
  target_amount: number
  approved_amount: number
  status: string
  quantity: number
  created_at: string
  decided_at: string | null
  table: { price: number } | null
  payment_method: { name: string } | null
  tranches: Array<{
    id: string
    amount: number
    status: string
    created_at: string
    decided_at: string | null
  }>
}

interface TicketRecord {
  id: string
  full_name: string
  quantity: number
  promotion_amount: number
  promotion_applied_at: string | null
  updated_at: string
  status: string
  created_at: string
  table: { price: number } | null
  payment_method: { name: string } | null
}

interface UpgradeRecord {
  id: string
  amount: number
  created_at: string
  payment_method: { name: string } | null
}

const periods: Array<{ value: Period; label: string }> = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '90 derniers jours' },
  { value: '365', label: '12 derniers mois' },
  { value: 'all', label: 'Depuis le début' },
]

const currency = (amount: number) => `${amount.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} F`
const dateOnly = (value: string) => value.slice(0, 10)
const localDateKey = (date: Date) => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const localToday = () => localDateKey(new Date())

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function TrendChart({ records, period }: { records: FinanceRecord[]; period: Period }) {
  const chartContainer = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(720)

  useEffect(() => {
    const element = chartContainer.current
    if (!element) return

    const observer = new ResizeObserver(entries => {
      const width = Math.floor(entries[0]?.contentRect.width || 0)
      if (width > 0) setContainerWidth(width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const monthly = period === '365' || period === 'all'
  const bucketKey = (date: Date) => {
    if (monthly) return monthKey(date)
    if (period === '90') {
      const weekStart = new Date(date)
      weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7))
      return localDateKey(weekStart)
    }
    return localDateKey(date)
  }
  const keys: string[] = []
  if (monthly) {
    const firstRecord = records.reduce<Date | null>((earliest, record) => {
      const date = new Date(`${dateOnly(record.occurred_on)}T00:00:00`)
      return !earliest || date < earliest ? date : earliest
    }, null)
    const start = firstRecord ? new Date(firstRecord.getFullYear(), firstRecord.getMonth(), 1) : new Date(today.getFullYear(), today.getMonth(), 1)
    const end = new Date(today.getFullYear(), today.getMonth(), 1)
    for (const cursor = new Date(start); cursor <= end; cursor.setMonth(cursor.getMonth() + 1)) {
      keys.push(monthKey(cursor))
    }
  } else if (period === '90') {
    const start = new Date(today)
    start.setDate(start.getDate() - 89)
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
    const end = new Date(today)
    end.setDate(end.getDate() - ((end.getDay() + 6) % 7))
    for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 7)) {
      keys.push(localDateKey(cursor))
    }
  } else {
    const start = new Date(today)
    start.setDate(start.getDate() - 29)
    for (const cursor = new Date(start); cursor <= today; cursor.setDate(cursor.getDate() + 1)) {
      keys.push(localDateKey(cursor))
    }
  }

  const totals = new Map(keys.map(key => [key, { income: 0, expense: 0 }]))
  records.forEach(record => {
    const date = new Date(`${dateOnly(record.occurred_on)}T00:00:00`)
    const total = totals.get(bucketKey(date))
    if (total) total[record.flow] += Number(record.amount)
  })

  const values = keys.map(key => totals.get(key)!)
  const maxAmount = Math.max(1, ...values.flatMap(value => [value.income, value.expense]))
  const left = 44
  const top = 14
  const chartHeight = 178
  const keepLongHistoryScrollable = period === 'all' && keys.length > 24
  const svgWidth = keepLongHistoryScrollable
    ? Math.max(720, keys.length * 22)
    : Math.max(280, containerWidth)
  const chartWidth = svgWidth - left - 10
  const step = chartWidth / Math.max(keys.length, 1)
  const barWidth = Math.min(12, step * 0.3)
  const labelInterval = Math.max(Math.ceil(keys.length / 18), Math.ceil(28 / step))
  const labelForKey = (key: string) => {
    const date = new Date(`${key}${monthly ? '-01T00:00:00' : 'T00:00:00'}`)
    if (monthly) return new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' }).format(date)
    if (period === '90') return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date)
    return String(date.getDate())
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-4 text-xs text-gray-600">
        <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />Entrées</span>
        <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-rose-400" />Sorties</span>
      </div>
      <div ref={chartContainer} className="min-w-0 overflow-x-auto">
      <svg
        viewBox={`0 0 ${svgWidth} 232`}
        className={keepLongHistoryScrollable ? 'block h-auto' : 'block h-auto w-full max-w-full'}
        style={keepLongHistoryScrollable ? { width: `${svgWidth}px` } : undefined}
        role="img"
        aria-label={`Entrées et sorties pour ${period === 'all' ? 'tout l’historique' : `les ${period} derniers jours`}`}
      >
        {[0, 1, 2, 3].map(index => {
          const y = top + (chartHeight / 3) * index
          const amount = maxAmount * (1 - index / 3)
          return (
            <g key={index}>
              <line x1={left} y1={y} x2={svgWidth - 10} y2={y} stroke="#e5e7eb" strokeDasharray={index === 3 ? undefined : '3 4'} />
              <text x={left - 6} y={y + 4} textAnchor="end" fill="#9ca3af" fontSize="9">{Math.round(amount / 1000)}k</text>
            </g>
          )
        })}
        {keys.map((key, index) => {
          const value = values[index]
          const center = left + step * index + step / 2
          const incomeHeight = value.income / maxAmount * chartHeight
          const expenseHeight = value.expense / maxAmount * chartHeight
          return (
            <g key={key}>
              <rect x={center - barWidth - 2} y={top + chartHeight - incomeHeight} width={barWidth} height={incomeHeight} rx="3" fill="#10b981">
                <title>{labelForKey(key)} : entrées {currency(value.income)}</title>
              </rect>
              <rect x={center + 2} y={top + chartHeight - expenseHeight} width={barWidth} height={expenseHeight} rx="3" fill="#fb7185">
                <title>{labelForKey(key)} : sorties {currency(value.expense)}</title>
              </rect>
              {(index % labelInterval === 0 || index === keys.length - 1) && (
                <text x={center} y={top + chartHeight + 19} textAnchor="middle" fill="#6b7280" fontSize="9">{labelForKey(key)}</text>
              )}
            </g>
          )
        })}
      </svg>
      </div>
    </div>
  )
}

function IncomeComposition({ records }: { records: FinanceRecord[] }) {
  const sources = useMemo(() => {
    const totals = new Map<string, number>()
    records.filter(record => record.flow === 'income').forEach(record => {
      totals.set(record.origin, (totals.get(record.origin) || 0) + Number(record.amount))
    })
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1])
    const topSources = sorted.slice(0, 5)
    const otherTotal = sorted.slice(5).reduce((sum, [, amount]) => sum + amount, 0)
    return otherTotal > 0 ? [...topSources, ['Autres sources', otherTotal] as [string, number]] : topSources
  }, [records])
  const total = sources.reduce((sum, [, amount]) => sum + amount, 0)
  const circumference = 2 * Math.PI * 72
  const colors = ['#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b', '#f43f5e']
  let offset = 0

  if (!total) return <p className="py-12 text-center text-sm text-gray-500">Aucune entrée sur cette période.</p>

  return (
    <div className="flex min-w-0 flex-col items-center gap-5 sm:flex-row">
      <svg viewBox="0 0 180 180" className="h-44 w-44 shrink-0" role="img" aria-label="Répartition des entrées par origine">
        <circle cx="90" cy="90" r="72" fill="none" stroke="#f3f4f6" strokeWidth="22" />
        {sources.map(([origin, amount], index) => {
          const length = amount / total * circumference
          const segment = (
            <circle
              key={origin}
              cx="90"
              cy="90"
              r="72"
              fill="none"
              stroke={colors[index]}
              strokeWidth="22"
              strokeDasharray={`${length} ${circumference - length}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 90 90)"
            >
              <title>{origin} : {currency(amount)}</title>
            </circle>
          )
          offset += length
          return segment
        })}
        <text x="90" y="86" textAnchor="middle" fill="#6b7280" fontSize="11">Entrées</text>
        <text x="90" y="104" textAnchor="middle" fill="#111827" fontSize="13" fontWeight="700">{currency(total)}</text>
      </svg>
      <ul className="w-full min-w-0 space-y-3 sm:w-auto sm:flex-1">
        {sources.map(([origin, amount], index) => (
          <li key={origin} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2 text-gray-600">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colors[index] }} />
              <span className="truncate">{origin}</span>
            </span>
            <span className="shrink-0 font-semibold text-gray-900">{currency(amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function AdminFinance() {
  const { user } = useAuth()
  const [records, setRecords] = useState<FinanceRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [period, setPeriod] = useState<Period>('all')
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [flow, setFlow] = useState<FinanceFlow>('expense')
  const [amount, setAmount] = useState('')
  const [origin, setOrigin] = useState('')
  const [reason, setReason] = useState('')
  const [occurredOn, setOccurredOn] = useState(localToday())

  useEffect(() => {
    let active = true
    const loadFinance = async () => {
      setLoading(true)
      setError(null)
      const [manualResult, requestsResult, ticketsResult, upgradesResult] = await Promise.all([
        supabase.from('finance_transactions').select('*').order('occurred_on', { ascending: false }),
        supabase.from('ticket_requests').select('id, ticket_id, payment_mode, target_amount, approved_amount, status, quantity, created_at, decided_at, table:tables(price), payment_method:payment_methods(name), tranches:ticket_payment_tranches(id, amount, status, created_at, decided_at)'),
        supabase.from('tickets').select('id, full_name, quantity, promotion_amount, promotion_applied_at, updated_at, status, created_at, table:tables(price), payment_method:payment_methods(name)'),
        supabase.from('ticket_upgrades').select('id, amount, created_at, payment_method:payment_methods(name)'),
      ])
      const queryError = manualResult.error || requestsResult.error || ticketsResult.error || upgradesResult.error
      if (queryError) {
        if (active) {
          setError(`Impossible de charger les données financières : ${queryError.message}`)
          setLoading(false)
        }
        return
      }

      const requestRows = (requestsResult.data || []) as unknown as TicketRequestRecord[]
      const ticketRows = (ticketsResult.data || []) as unknown as TicketRecord[]
      const upgradeRows = (upgradesResult.data || []) as unknown as UpgradeRecord[]
      const linkedTicketIds = new Set(requestRows.flatMap(request => request.ticket_id ? [request.ticket_id] : []))
      const ticketIncome: FinanceRecord[] = []

      requestRows.forEach(request => {
        const paymentOrigin = `Billetterie · ${request.payment_method?.name || 'Mode de paiement inconnu'}`
        if (request.payment_mode === 'installment') {
          (request.tranches || [])
            .filter(tranche => tranche.status === 'approved')
            .forEach(tranche => ticketIncome.push({
              id: `tranche-${tranche.id}`,
              flow: 'income',
              amount: Number(tranche.amount),
              origin: paymentOrigin,
              reason: 'Versement de réservation approuvé',
              occurred_on: dateOnly(tranche.decided_at || tranche.created_at),
              created_by: '',
              created_at: tranche.created_at,
              source: 'ticket',
            }))
          return
        }

        if (request.status !== 'approved') return
        const requestAmount = Number(request.approved_amount) || Number(request.target_amount) || Number(request.table?.price || 0) * Number(request.quantity || 0)
        if (requestAmount <= 0) return
        const occurredAt = request.decided_at || request.created_at
        ticketIncome.push({
          id: `request-${request.id}`,
          flow: 'income',
          amount: requestAmount,
          origin: paymentOrigin,
          reason: 'Réservation payée intégralement',
          occurred_on: dateOnly(occurredAt),
          created_by: '',
          created_at: occurredAt,
          source: 'ticket',
        })
      })

      ticketRows.forEach(ticket => {
        if (linkedTicketIds.has(ticket.id) || !['approved', 'used'].includes(ticket.status)) return
        const ticketAmount = Number(ticket.table?.price || 0) * Number(ticket.quantity || 0)
        if (ticketAmount <= 0) return
        ticketIncome.push({
          id: `ticket-${ticket.id}`,
          flow: 'income',
          amount: ticketAmount,
          origin: 'Billetterie · Billet historique',
          reason: 'Billet validé · montant calculé selon le tarif de la table',
          occurred_on: dateOnly(ticket.created_at),
          created_by: '',
          created_at: ticket.created_at,
          source: 'ticket',
        })
      })

      ticketRows
        .filter(ticket => Number(ticket.promotion_amount) > 0)
        .forEach(ticket => {
          const promotionDate = ticket.promotion_applied_at || ticket.updated_at
          ticketIncome.push({
            id: `promotion-${ticket.id}`,
            flow: 'expense',
            amount: Number(ticket.promotion_amount),
            origin: 'Billetterie · PROMO',
            reason: `Réduction accordée · ${ticket.full_name}`,
            occurred_on: dateOnly(promotionDate),
            created_by: '',
            created_at: promotionDate,
            source: 'ticket',
          })
        })

      upgradeRows.forEach(upgrade => ticketIncome.push({
        id: `upgrade-${upgrade.id}`,
        flow: 'income',
        amount: Number(upgrade.amount),
        origin: `Billetterie · Supplément${upgrade.payment_method?.name ? ` · ${upgrade.payment_method.name}` : ''}`,
        reason: 'Supplément de billet enregistré',
        occurred_on: dateOnly(upgrade.created_at),
        created_by: '',
        created_at: upgrade.created_at,
        source: 'ticket',
      }))

      const manualIncome = (manualResult.data || []).map(transaction => ({
        ...(transaction as FinanceTransaction),
        source: 'manual' as const,
      }))
      if (active) {
        setRecords([...manualIncome, ...ticketIncome].sort((a, b) =>
          b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at),
        ))
        setLoading(false)
      }
    }

    loadFinance().catch((loadError: unknown) => {
      if (active) {
        setError(`Erreur inattendue lors du chargement : ${loadError instanceof Error ? loadError.message : String(loadError)}`)
        setLoading(false)
      }
    })

    return () => { active = false }
  }, [])

  const periodRecords = useMemo(() => {
    const today = localToday()
    if (period === 'all') return records.filter(record => record.occurred_on <= today)
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() - Number(period) + 1)
    return records.filter(record => record.occurred_on <= today && new Date(`${record.occurred_on}T00:00:00`) >= start)
  }, [period, records])

  const totals = useMemo(() => {
    const income = periodRecords.filter(record => record.flow === 'income').reduce((sum, record) => sum + Number(record.amount), 0)
    const expense = periodRecords.filter(record => record.flow === 'expense').reduce((sum, record) => sum + Number(record.amount), 0)
    const expensesByOrigin = new Map<string, number>()
    periodRecords.filter(record => record.flow === 'expense').forEach(record => {
      expensesByOrigin.set(record.origin, (expensesByOrigin.get(record.origin) || 0) + Number(record.amount))
    })
    const topExpense = [...expensesByOrigin.entries()].sort((a, b) => b[1] - a[1])[0]
    return { income, expense, balance: income - expense, topExpense }
  }, [periodRecords])

  const previousIncome = useMemo(() => {
    if (period === 'all') return null
    const days = Number(period)
    const currentStart = new Date()
    currentStart.setHours(0, 0, 0, 0)
    currentStart.setDate(currentStart.getDate() - days + 1)
    const previousEnd = new Date(currentStart)
    previousEnd.setDate(previousEnd.getDate() - 1)
    const previousStart = new Date(previousEnd)
    previousStart.setDate(previousStart.getDate() - days + 1)
    return records
      .filter(record => {
        const date = new Date(`${record.occurred_on}T00:00:00`)
        return date >= previousStart && date <= previousEnd && record.flow === 'income'
      })
      .reduce((sum, record) => sum + Number(record.amount), 0)
  }, [period, records])

  const incomeTrend = previousIncome === null
    ? 'Total réellement encaissé · historique complet'
    : previousIncome === 0
      ? totals.income > 0 ? 'Nouvelles recettes sur la période' : 'Aucune recette sur les périodes comparées'
      : `${totals.income >= previousIncome ? '+' : ''}${(((totals.income - previousIncome) / previousIncome) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}% vs période précédente`

  const saveTransaction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const numericAmount = Number(amount)
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !origin.trim() || !reason.trim() || !occurredOn || occurredOn > localToday() || !user) {
      setFormError(!user ? 'Votre session a expiré. Reconnectez-vous pour enregistrer une opération.' : 'Vérifiez le montant, l’origine, le motif et la date.')
      return
    }

    setSaving(true)
    setFormError(null)
    const { data, error: insertError } = await supabase
      .from('finance_transactions')
      .insert({
        flow,
        amount: Math.round(numericAmount * 100) / 100,
        origin: origin.trim(),
        reason: reason.trim(),
        occurred_on: occurredOn,
        created_by: user.id,
      })
      .select('*')
      .single()

    if (insertError) {
      setFormError(`Impossible d’enregistrer l’opération : ${insertError.message}`)
      setSaving(false)
      return
    }

    const insertedRecord: FinanceRecord = { ...(data as FinanceTransaction), source: 'manual' }
    setRecords(previous => [...previous, insertedRecord].sort((a, b) =>
      b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at),
    ))
    setAmount('')
    setOrigin('')
    setReason('')
    setOccurredOn(localToday())
    setShowForm(false)
    setSaving(false)
  }

  const openForm = (nextFlow: FinanceFlow) => {
    setFlow(nextFlow)
    setFormError(null)
    setShowForm(true)
  }

  const transactionRows = [...periodRecords].sort((a, b) =>
    b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at),
  )

  return (
    <div className="p-4 pb-24 sm:p-6 md:p-8">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-accent-700">Pilotage événement</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">Gestion financière</h1>
          <p className="mt-1 text-sm text-gray-500">Recettes de billetterie synchronisées automatiquement ; saisissez les autres opérations.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => openForm('income')} className="btn-success inline-flex w-full items-center justify-center gap-2 sm:w-auto">
            <ArrowDownLeft className="h-4 w-4" /> Ajouter une entrée
          </button>
          <button type="button" onClick={() => openForm('expense')} className="btn-danger inline-flex w-full items-center justify-center gap-2 sm:w-auto">
            <ArrowUpRight className="h-4 w-4" /> Ajouter une sortie
          </button>
        </div>
      </div>

      {error && <div role="alert" className="mb-5 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700">{error}</div>}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">Les paiements, suppléments et réductions PROMO sont comptabilisés automatiquement.</p>
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          Période
          <select value={period} onChange={event => setPeriod(event.target.value as Period)} className="input-field w-auto py-2">
            {periods.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-primary-600" /></div>
      ) : (
        <>
          <section className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <div className="card p-4 sm:p-5">
              <div className="flex items-center justify-between"><span className="text-sm text-gray-500">Entrées</span><ArrowDownLeft className="h-5 w-5 text-emerald-600" /></div>
              <p className="mt-3 text-xl font-bold text-gray-900 sm:text-2xl">{currency(totals.income)}</p>
              <p className="mt-1 text-xs text-gray-500">{incomeTrend}</p>
            </div>
            <div className="card p-4 sm:p-5">
              <div className="flex items-center justify-between"><span className="text-sm text-gray-500">Sorties</span><ArrowUpRight className="h-5 w-5 text-rose-600" /></div>
              <p className="mt-3 text-xl font-bold text-gray-900 sm:text-2xl">{currency(totals.expense)}</p>
              <p className="mt-1 text-xs text-gray-500">Dépenses enregistrées</p>
            </div>
            <div className="card p-4 sm:p-5">
              <div className="flex items-center justify-between"><span className="text-sm text-gray-500">Solde net</span><Wallet className={`h-5 w-5 ${totals.balance >= 0 ? 'text-blue-600' : 'text-rose-600'}`} /></div>
              <p className={`mt-3 text-xl font-bold sm:text-2xl ${totals.balance >= 0 ? 'text-gray-900' : 'text-rose-700'}`}>{currency(totals.balance)}</p>
              <p className="mt-1 text-xs text-gray-500">Entrées moins sorties sur la période</p>
            </div>
            <div className="card p-4 sm:p-5">
              <div className="flex items-center justify-between"><span className="text-sm text-gray-500">Dépense principale</span><TrendingDown className="h-5 w-5 text-amber-600" /></div>
              <p className="mt-3 truncate text-lg font-bold text-gray-900">{totals.topExpense?.[0] || 'Aucune'}</p>
              <p className="mt-1 text-xs text-gray-500">{totals.topExpense ? currency(totals.topExpense[1]) : 'Aucune sortie sur la période'}</p>
            </div>
          </section>

          <section className="mb-6 grid min-w-0 gap-4 xl:grid-cols-[1.6fr_1fr]">
            <div className="card min-w-0 p-4 sm:p-6">
              <div className="mb-4 flex items-start gap-3">
                <div className="rounded-lg bg-emerald-50 p-2"><TrendingUp className="h-5 w-5 text-emerald-600" /></div>
                <div>
                  <h2 className="font-semibold text-gray-900">Tendance des flux</h2>
                  <p className="text-xs text-gray-500">
                    {period === '30' ? 'Évolution quotidienne' : period === '90' ? 'Évolution hebdomadaire' : period === '365' ? 'Évolution mensuelle · 12 mois' : 'Évolution mensuelle · historique complet'}
                  </p>
                </div>
              </div>
              <TrendChart records={periodRecords} period={period} />
            </div>
            <div className="card min-w-0 p-4 sm:p-6">
              <div className="mb-2 flex items-start gap-3">
                <div className="rounded-lg bg-sky-50 p-2"><Coins className="h-5 w-5 text-sky-600" /></div>
                <div>
                  <h2 className="font-semibold text-gray-900">Origine des entrées</h2>
                  <p className="text-xs text-gray-500">Principales sources sur la période</p>
                </div>
              </div>
              <IncomeComposition records={periodRecords} />
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div>
                <h2 className="font-semibold text-gray-900">Journal des opérations</h2>
                <p className="text-xs text-gray-500">{transactionRows.length} opération(s) pour la période choisie</p>
              </div>
              <span className="text-xs text-gray-400">Les paiements de billets sont calculés automatiquement.</span>
            </div>
            {transactionRows.length === 0 ? (
              <p className="p-10 text-center text-sm text-gray-500">Aucune opération enregistrée sur cette période.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px]">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">Date</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">Type</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">Origine</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">Motif</th>
                      <th className="px-4 py-3 text-right text-xs font-semibold uppercase text-gray-500">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {transactionRows.map(record => (
                      <tr key={record.id} className="align-top">
                        <td className="whitespace-nowrap px-4 py-3 text-sm text-gray-600">{new Date(`${record.occurred_on}T00:00:00`).toLocaleDateString('fr-FR')}</td>
                        <td className="px-4 py-3">
                          <span className={`badge ${record.flow === 'income' ? 'badge-approved' : 'badge-rejected'}`}>
                            {record.flow === 'income' ? 'Entrée' : 'Sortie'}
                          </span>
                          {record.source === 'ticket' && <span className="ml-1 text-[10px] text-gray-400">Auto</span>}
                        </td>
                        <td className="max-w-[220px] px-4 py-3 text-sm text-gray-700">{record.origin}</td>
                        <td className="max-w-[320px] px-4 py-3 text-sm text-gray-500">{record.reason}</td>
                        <td className={`whitespace-nowrap px-4 py-3 text-right text-sm font-semibold ${record.flow === 'income' ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {record.flow === 'expense' ? '−' : '+'}{currency(Number(record.amount))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {showForm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" onClick={() => { if (!saving) setShowForm(false) }}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white" onClick={event => event.stopPropagation()}>
            <form onSubmit={saveTransaction} className="p-5 sm:p-6">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">Ajouter une {flow === 'income' ? 'entrée' : 'sortie'}</h2>
                  <p className="mt-1 text-sm text-gray-500">Les recettes de billets sont ajoutées automatiquement, ne les ressaisissez pas ici.</p>
                </div>
                <button type="button" aria-label="Fermer" onClick={() => setShowForm(false)} disabled={saving} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100">
                  <X className="h-5 w-5" />
                </button>
              </div>
              {formError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{formError}</div>}
              <div className="space-y-4">
                <div>
                  <label htmlFor="finance-flow" className="mb-1.5 block text-sm font-medium text-gray-700">Type d’opération</label>
                  <select id="finance-flow" value={flow} onChange={event => setFlow(event.target.value as FinanceFlow)} className="input-field" disabled={saving}>
                    <option value="income">Entrée</option>
                    <option value="expense">Sortie</option>
                  </select>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="finance-amount" className="mb-1.5 block text-sm font-medium text-gray-700">Montant (F)</label>
                    <input id="finance-amount" type="number" min="0.01" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)} className="input-field" disabled={saving} />
                  </div>
                  <div>
                    <label htmlFor="finance-date" className="mb-1.5 block text-sm font-medium text-gray-700">Date</label>
                    <input id="finance-date" type="date" max={localToday()} required value={occurredOn} onChange={event => setOccurredOn(event.target.value)} className="input-field" disabled={saving} />
                  </div>
                </div>
                <div>
                  <label htmlFor="finance-origin" className="mb-1.5 block text-sm font-medium text-gray-700">Origine</label>
                  <input id="finance-origin" list="finance-origin-options" maxLength={120} required value={origin} onChange={event => setOrigin(event.target.value)} className="input-field" placeholder="Ex. Sponsoring, transport..." disabled={saving} />
                  <datalist id="finance-origin-options">
                    {['Sponsoring', 'Don', 'Location', 'Transport', 'Communication', 'Décoration', 'Restauration', 'Autre'].map(option => <option key={option} value={option} />)}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="finance-reason" className="mb-1.5 block text-sm font-medium text-gray-700">Motif</label>
                  <textarea id="finance-reason" maxLength={500} required value={reason} onChange={event => setReason(event.target.value)} className="input-field min-h-24" placeholder="Décrivez brièvement l’opération..." disabled={saving} />
                </div>
              </div>
              <div className="mt-6 flex gap-3">
                <button type="button" onClick={() => setShowForm(false)} className="btn-secondary flex-1" disabled={saving}>Annuler</button>
                <button type="submit" className="btn-primary flex flex-1 items-center justify-center gap-2" disabled={saving}>
                  {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Plus className="h-4 w-4" /> Enregistrer</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
