import { useEffect, useState, useCallback } from 'react'
import { Search, Loader2, CheckCircle, XCircle, Eye, Filter, Download, FileText, Image as ImageIcon, Mail, Printer, ArrowUpCircle, Upload, Pencil } from 'lucide-react'
import { supabase, STORAGE_BUCKET, supabaseUrl } from '../../lib/supabase'
import { PaymentMethod, TableSeat, TicketRequest, TicketWithRelations, TicketStatus } from '../../types'
import { getTicketSeatCount } from '../../lib/ticketSeats'
import { Link, useNavigate } from 'react-router-dom'

type FilterStatus = 'all' | TicketStatus
type PromoFilter = 'all' | 'promoted' | 'not_promoted'

type AdminTicketsView = 'reservations' | 'tickets'

interface TableAccounting {
  id: string
  name: string
  issuedTickets: number
  places: number
  expectedAmount: number
  collectedAmount: number
}

interface PaymentMethodAccounting {
  id: string
  name: string
  collectedAmount: number
}

interface TicketUpgrade {
  id: string
  ticket_id: string
  from_table_id: string
  to_table_id: string
  payment_method_id: string
  payment_proof_path: string
  amount: number
  created_at: string
}

export default function AdminTickets({ view = 'tickets' }: { view?: AdminTicketsView }) {
  const [tickets, setTickets] = useState<TicketWithRelations[]>([])
  const [requests, setRequests] = useState<TicketRequest[]>([])
  const [upgrades, setUpgrades] = useState<TicketUpgrade[]>([])
  const [ticketTypes, setTicketTypes] = useState<TableSeat[]>([])
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([])
  const [loading, setLoading] = useState(true)
  const [ticketError, setTicketError] = useState<string | null>(null)
  const [ticketsLoadError, setTicketsLoadError] = useState<string | null>(null)
  const [requestsLoading, setRequestsLoading] = useState(true)
  const [requestError, setRequestError] = useState<string | null>(null)
  const [requestsLoadError, setRequestsLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all')
  const [tableFilter, setTableFilter] = useState('all')
  const [promoFilter, setPromoFilter] = useState<PromoFilter>('all')
  const [selectedTicket, setSelectedTicket] = useState<TicketWithRelations | null>(null)
  const [editingTicket, setEditingTicket] = useState(false)
  const [ticketEditForm, setTicketEditForm] = useState({ full_name: '', phone: '', table_id: '', quantity: 1, promotion_amount: '0', admin_notes: '' })
  const [ticketEditError, setTicketEditError] = useState<string | null>(null)
  const [rejectNotes, setRejectNotes] = useState('')
  const [showRejectModal, setShowRejectModal] = useState(false)
  const [proofUrl, setProofUrl] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [upgradeError, setUpgradeError] = useState<string | null>(null)
  const [upgradeLedgerError, setUpgradeLedgerError] = useState<string | null>(null)
  const [showUpgradeModal, setShowUpgradeModal] = useState(false)
  const [upgradeTableId, setUpgradeTableId] = useState('')
  const [upgradePaymentMethodId, setUpgradePaymentMethodId] = useState('')
  const [upgradeProof, setUpgradeProof] = useState<File | null>(null)
  const [installmentRequest, setInstallmentRequest] = useState<TicketRequest | null>(null)
  const [installmentAmount, setInstallmentAmount] = useState('')
  const [installmentProof, setInstallmentProof] = useState<File | null>(null)
  const [installmentError, setInstallmentError] = useState<string | null>(null)

  const loadTickets = useCallback(() => {
    setLoading(true)
    supabase
      .from('tickets')
      .select('*, table:tables(*), payment_method:payment_methods(*)')
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) {
          setTicketError(error.message)
          setTicketsLoadError(error.message)
        } else {
          setTickets(data as TicketWithRelations[] || [])
          setTicketError(null)
          setTicketsLoadError(null)
        }
        setLoading(false)
      })
  }, [])

  const loadRequests = useCallback(async () => {
    setRequestsLoading(true)
    const [{ data, error }, { data: upgradeData, error: upgradeError }] = await Promise.all([
      supabase
      .from('ticket_requests')
      .select('*, table:tables(*), payment_method:payment_methods(*), ticket:tickets(qr_token), tranches:ticket_payment_tranches(*)')
      .order('created_at', { ascending: false }),
      supabase
        .from('ticket_upgrades')
        .select('*')
        .order('created_at', { ascending: false }),
    ])

    if (error) {
      setRequestError(error.message)
      setRequestsLoadError(error.message)
    } else {
      setRequests((data || []) as TicketRequest[])
      setRequestError(null)
      setRequestsLoadError(null)
    }
    if (upgradeError) {
      setUpgradeLedgerError(upgradeError.message)
      setUpgrades([])
    } else {
      setUpgradeLedgerError(null)
      setUpgrades((upgradeData || []) as TicketUpgrade[])
    }
    setRequestsLoading(false)
  }, [])

  const loadUpgradeOptions = useCallback(async () => {
    const [{ data: tableData, error: tableError }, { data: paymentData, error: paymentError }] = await Promise.all([
      supabase.from('tables').select('*').order('price', { ascending: true }),
      supabase.from('payment_methods').select('*').eq('is_active', true).order('name', { ascending: true }),
    ])

    if (tableError) {
      setUpgradeError(`Impossible de charger les types de billet : ${tableError.message}`)
      return
    }
    if (paymentError) {
      setUpgradeError(`Impossible de charger les modes de paiement : ${paymentError.message}`)
      return
    }
    setTicketTypes((tableData || []) as TableSeat[])
    setPaymentMethods((paymentData || []) as PaymentMethod[])
  }, [])

  useEffect(() => {
    loadTickets()
    loadRequests()
    loadUpgradeOptions()
  }, [loadTickets, loadRequests, loadUpgradeOptions])

  const loadProofUrl = async (path: string | null) => {
    if (!path) { setProofUrl(null); return }
    const { data } = await supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path)
    setProofUrl(data.publicUrl)
  }

  const updateStatus = async (ticket: TicketWithRelations, status: TicketStatus, notes?: string) => {
    setActionLoading(true)
    const updates: Record<string, unknown> = { status, updated_at: new Date().toISOString() }
    if (notes !== undefined) updates.admin_notes = notes

    const { error } = await supabase.from('tickets').update(updates).eq('id', ticket.id)
    if (!error) {
      loadTickets()
      if (selectedTicket?.id === ticket.id) {
        setSelectedTicket({ ...ticket, status, admin_notes: notes ?? ticket.admin_notes })
      }
    } else {
      setTicketError(`Impossible de mettre à jour le billet : ${error.message}`)
    }
    setActionLoading(false)
    setShowRejectModal(false)
    setRejectNotes('')
  }

  const openTicketEdit = (ticket: TicketWithRelations) => {
    setSelectedTicket(ticket)
    setTicketEditForm({
      full_name: ticket.full_name,
      phone: ticket.phone,
      table_id: ticket.table_id || '',
      quantity: ticket.quantity,
      promotion_amount: String(Number(ticket.promotion_amount) || 0),
      admin_notes: ticket.admin_notes || '',
    })
    setTicketEditError(null)
    setEditingTicket(true)
  }

  const saveTicketEdit = async () => {
    if (!selectedTicket) return
    const fullName = ticketEditForm.full_name.trim()
    const phone = ticketEditForm.phone.trim()
    if (!fullName || !phone || !ticketEditForm.table_id) {
      setTicketEditError('Le nom, le téléphone et le type de billet sont obligatoires.')
      return
    }
    if (!Number.isInteger(ticketEditForm.quantity) || ticketEditForm.quantity < 1 || ticketEditForm.quantity > 10) {
      setTicketEditError('Le nombre de billets doit être compris entre 1 et 10.')
      return
    }
    const promotionAmount = Number(ticketEditForm.promotion_amount)
    const selectedTable = ticketTypes.find(table => table.id === ticketEditForm.table_id)
    const ticketTotal = Number(selectedTable?.price || 0) * ticketEditForm.quantity
    if (!Number.isFinite(promotionAmount) || promotionAmount < 0 || promotionAmount > ticketTotal) {
      setTicketEditError(`La réduction doit être comprise entre 0 et ${ticketTotal.toLocaleString('fr-FR')} F.`)
      return
    }

    setActionLoading(true)
    setTicketEditError(null)
    const { error } = await supabase.rpc('admin_update_ticket', {
      p_ticket_id: selectedTicket.id,
      p_full_name: fullName,
      p_phone: phone,
      p_table_id: ticketEditForm.table_id,
      p_quantity: ticketEditForm.quantity,
      p_promotion_amount: Math.round(promotionAmount * 100) / 100,
      p_admin_notes: ticketEditForm.admin_notes.trim(),
    })

    if (error) {
      setTicketEditError(`Impossible de modifier le billet : ${error.message}`)
      setActionLoading(false)
      return
    }

    setEditingTicket(false)
    setSelectedTicket(null)
    await Promise.all([loadTickets(), loadRequests()])
    setActionLoading(false)
  }

  const openUpgradeModal = (ticket: TicketWithRelations) => {
    setSelectedTicket(ticket)
    setUpgradeError(null)
    setUpgradeProof(null)
    setUpgradeTableId('')
    setUpgradePaymentMethodId(paymentMethods[0]?.id || '')
    setShowUpgradeModal(true)
  }

  const upgradeTicket = async () => {
    if (!selectedTicket || !upgradeProof) {
      setUpgradeError('Sélectionnez une preuve de paiement avant de continuer.')
      return
    }

    const currentPrice = Number(selectedTicket.table?.price)
    const targetTable = ticketTypes.find(table => table.id === upgradeTableId)
    if (!targetTable || Number(targetTable.price) <= currentPrice) {
      setUpgradeError('Le type choisi doit être plus cher que le type actuel.')
      return
    }
    if (!upgradePaymentMethodId) {
      setUpgradeError('Sélectionnez le mode de paiement utilisé.')
      return
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(upgradeProof.type)) {
      setUpgradeError('La preuve doit être une image JPG, PNG, WebP ou un PDF.')
      return
    }
    if (upgradeProof.size > 10 * 1024 * 1024) {
      setUpgradeError('La preuve ne doit pas dépasser 10 Mo.')
      return
    }

    setActionLoading(true)
    setUpgradeError(null)
    const safeFileName = upgradeProof.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    const proofPath = `ticket-upgrades/${selectedTicket.id}/${crypto.randomUUID()}-${safeFileName}`
    const { error: uploadError } = await supabase.storage.from(STORAGE_BUCKET).upload(proofPath, upgradeProof, {
      contentType: upgradeProof.type,
      upsert: false,
    })
    if (uploadError) {
      setUpgradeError(`Impossible d’envoyer la preuve : ${uploadError.message}`)
      setActionLoading(false)
      return
    }

    const { error } = await supabase.rpc('upgrade_ticket', {
      p_ticket_id: selectedTicket.id,
      p_new_table_id: targetTable.id,
      p_payment_method_id: upgradePaymentMethodId,
      p_payment_proof_path: proofPath,
    })
    if (error) {
      const { error: cleanupError } = await supabase.storage.from(STORAGE_BUCKET).remove([proofPath])
      setUpgradeError(
        `L’upgrade n’a pas été enregistré : ${error.message}${cleanupError ? ` La preuve envoyée n’a pas pu être supprimée : ${cleanupError.message}` : ''}`,
      )
      setActionLoading(false)
      return
    }

    setShowUpgradeModal(false)
    setSelectedTicket(null)
    setUpgradeProof(null)
    await Promise.all([loadTickets(), loadRequests()])
    setActionLoading(false)
  }

  const sendDecisionPush = async (requestId: string) => {
    setActionLoading(true)
    setRequestError(null)
    const { data, error } = await supabase.functions.invoke('send-ticket-decision-push', {
      body: { request_id: requestId },
    })
    await loadRequests()
    if (error) {
      setRequestError('Échec d’envoi')
    } else if (data?.status === 'failed') {
      setRequestError('Échec d’envoi')
    } else if (data?.status === 'sending') {
      setRequestError('La notification push est déjà en cours d’envoi. Réessayez dans quelques instants.')
    }
    setActionLoading(false)
  }

  const decideRequest = async (request: TicketRequest, decision: 'approved' | 'rejected') => {
    setActionLoading(true)
    setRequestError(null)
    const { error } = await supabase.rpc('decide_ticket_request', {
      p_request_id: request.id,
      p_decision: decision,
      p_admin_notes: '',
    })

    if (error) {
      setRequestError(`La décision n’a pas été enregistrée : ${error.message}`)
      setActionLoading(false)
      return
    }

    const { data, error: pushError } = await supabase.functions.invoke('send-ticket-decision-push', {
      body: { request_id: request.id },
    })
    await Promise.all([loadRequests(), loadTickets()])
    if (pushError) {
      setRequestError('Échec d’envoi')
    } else if (data?.status === 'failed') {
      setRequestError('Échec d’envoi')
    }
    setActionLoading(false)
  }

  const decideTranche = async (request: TicketRequest, trancheId: string, decision: 'approved' | 'rejected') => {
    setActionLoading(true)
    setRequestError(null)
    const { data: decisionData, error: decisionError } = await supabase.rpc('decide_ticket_payment_tranche', {
      p_tranche_id: trancheId,
      p_decision: decision,
      p_admin_notes: '',
    })
    if (decisionError) {
      setRequestError(`La tranche n’a pas été enregistrée : ${decisionError.message}`)
      setActionLoading(false)
      return
    }

    const { data: pushData, error: pushError } = await supabase.functions.invoke('send-ticket-decision-push', {
      body: { request_id: request.id, tranche_id: trancheId },
    })
    await Promise.all([loadRequests(), loadTickets()])
    if (pushError || pushData?.status === 'failed') setRequestError('Échec d’envoi')
    else if (decisionData?.remaining_amount === 0) setRequestError(null)
    setActionLoading(false)
  }

  const openAddInstallment = (request: TicketRequest) => {
    setInstallmentRequest(request)
    setInstallmentAmount('')
    setInstallmentProof(null)
    setInstallmentError(null)
  }

  const addInstallment = async () => {
    if (!installmentRequest || !installmentProof) {
      setInstallmentError('Sélectionnez une preuve de paiement avant de continuer.')
      return
    }

    const amount = Number(installmentAmount)
    const remaining = Math.max(0, Number(installmentRequest.target_amount) - Number(installmentRequest.approved_amount))
    const roundedAmount = Math.round(amount * 100) / 100
    if (!Number.isFinite(amount) || roundedAmount <= 0 || roundedAmount > remaining) {
      setInstallmentError(`Le montant doit être supérieur à 0 et ne pas dépasser le solde de ${remaining.toLocaleString('fr-FR')} F.`)
      return
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(installmentProof.type)) {
      setInstallmentError('La preuve doit être une image JPG, PNG, WebP ou un PDF.')
      return
    }
    if (installmentProof.size > 10 * 1024 * 1024) {
      setInstallmentError('La preuve ne doit pas dépasser 10 Mo.')
      return
    }

    setActionLoading(true)
    setInstallmentError(null)
    const safeFileName = installmentProof.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    const proofPath = `ticket-payment-tranches/${installmentRequest.id}/${crypto.randomUUID()}-${safeFileName}`
    const { error: uploadError } = await supabase.storage.from(STORAGE_BUCKET).upload(proofPath, installmentProof, {
      contentType: installmentProof.type,
      upsert: false,
    })
    if (uploadError) {
      setInstallmentError(`Impossible d’envoyer la preuve : ${uploadError.message}`)
      setActionLoading(false)
      return
    }

    const { data, error } = await supabase.rpc('admin_add_ticket_payment_tranche', {
      p_request_id: installmentRequest.id,
      p_amount: amount,
      p_payment_proof_path: proofPath,
    })
    if (error) {
      const { error: cleanupError } = await supabase.storage.from(STORAGE_BUCKET).remove([proofPath])
      setInstallmentError(
        `Le versement n’a pas été enregistré : ${error.message}${cleanupError ? ` La preuve envoyée n’a pas pu être supprimée : ${cleanupError.message}` : ''}`,
      )
      setActionLoading(false)
      return
    }

    setInstallmentRequest(null)
    const { data: pushData, error: pushError } = await supabase.functions.invoke('send-ticket-decision-push', {
      body: { request_id: installmentRequest.id, tranche_id: data?.tranche_id },
    })
    await Promise.all([loadRequests(), loadTickets()])
    if (pushError || pushData?.status === 'failed') {
      setRequestError('Versement enregistré, mais la notification push n’a pas pu être envoyée.')
    }
    setActionLoading(false)
  }

  const filtered = tickets.filter(t => {
    const matchesSearch = t.full_name.toLowerCase().includes(search.toLowerCase()) ||
      t.phone.includes(search) ||
      t.qr_token.toLowerCase().includes(search.toLowerCase())
    const matchesStatus = statusFilter === 'all' || t.status === statusFilter
    const matchesTable = tableFilter === 'all' || t.table_id === tableFilter
    const hasPromotion = Number(t.promotion_amount) > 0
    const matchesPromo = promoFilter === 'all' || (promoFilter === 'promoted' ? hasPromotion : !hasPromotion)
    return matchesSearch && matchesStatus && matchesTable && matchesPromo
  })

  const accountingByTable = new Map<string, TableAccounting>()
  const getTableAccounting = (id: string | null, name: string | undefined) => {
    const key = id || `unknown:${name || 'N/A'}`
    let accounting = accountingByTable.get(key)
    if (!accounting) {
      accounting = {
        id: key,
        name: name || 'Table indisponible',
        issuedTickets: 0,
        places: 0,
        expectedAmount: 0,
        collectedAmount: 0,
      }
      accountingByTable.set(key, accounting)
    }
    return accounting
  }
  const linkedTicketIds = new Set(requests.flatMap(request => request.ticket_id ? [request.ticket_id] : []))
  const upgradesByTicket = new Map<string, TicketUpgrade[]>()
  upgrades.forEach(upgrade => {
    const ticketUpgrades = upgradesByTicket.get(upgrade.ticket_id) || []
    ticketUpgrades.push(upgrade)
    upgradesByTicket.set(upgrade.ticket_id, ticketUpgrades)
  })

  requests.forEach(request => {
    if (request.status === 'rejected') return
    const linkedTicket = request.ticket_id ? tickets.find(ticket => ticket.id === request.ticket_id) : undefined
    const tableId = linkedTicket?.table_id || request.table_id
    const tableName = linkedTicket?.table?.name || request.table?.name
    const accounting = getTableAccounting(tableId, tableName)
    accounting.expectedAmount += linkedTicket
      ? Math.max(0, (Number(linkedTicket.table?.price) || 0) * (Number(linkedTicket.quantity) || 0) - (Number(linkedTicket.promotion_amount) || 0))
      : Number(request.target_amount) || 0
    const requestCollected = (Number(request.approved_amount) || 0) +
      (upgradesByTicket.get(request.ticket_id || '') || []).reduce((total, upgrade) => total + (Number(upgrade.amount) || 0), 0)
    accounting.collectedAmount += Math.max(0, requestCollected - (Number(linkedTicket?.promotion_amount) || 0))
  })

  tickets.forEach(ticket => {
    const hasReservation = linkedTicketIds.has(ticket.id)
    if (!hasReservation && ticket.status === 'rejected') return

    const accounting = getTableAccounting(ticket.table_id, ticket.table?.name)
    if (ticket.status === 'approved' || ticket.status === 'used') {
      accounting.issuedTickets += 1
      accounting.places += getTicketSeatCount(ticket, ticketTypes)
    }

    if (hasReservation) return
    const ticketAmount = Number(ticket.table?.price || 0) * (Number(ticket.quantity) || 0)
    const netTicketAmount = Math.max(0, ticketAmount - (Number(ticket.promotion_amount) || 0))
    if (ticket.status !== 'rejected') accounting.expectedAmount += netTicketAmount
    if (ticket.status === 'approved' || ticket.status === 'used') {
      accounting.collectedAmount += netTicketAmount
    }
  })

  const tableAccounting = [...accountingByTable.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'))

  const accountingByPaymentMethod = new Map<string, PaymentMethodAccounting>()
  const addPaymentAmount = (id: string | null, name: string | undefined, amount: number) => {
    const key = id || `unknown:${name || 'N/A'}`
    let accounting = accountingByPaymentMethod.get(key)
    if (!accounting) {
      accounting = {
        id: key,
        name: name || 'Mode de paiement indisponible',
        collectedAmount: 0,
      }
      accountingByPaymentMethod.set(key, accounting)
    }
    accounting.collectedAmount += amount
  }

  requests.forEach(request => {
    const linkedTicket = request.ticket_id ? tickets.find(ticket => ticket.id === request.ticket_id) : undefined
    addPaymentAmount(
      request.payment_method_id,
      request.payment_method?.name,
      Math.max(0, (Number(request.approved_amount) || 0) - (Number(linkedTicket?.promotion_amount) || 0)),
    )
  })
  upgrades.forEach(upgrade => {
    const paymentMethod = paymentMethods.find(method => method.id === upgrade.payment_method_id)
    addPaymentAmount(upgrade.payment_method_id, paymentMethod?.name, Number(upgrade.amount) || 0)
  })

  tickets.forEach(ticket => {
    if (linkedTicketIds.has(ticket.id) || (ticket.status !== 'approved' && ticket.status !== 'used')) return
    const ticketAmount = Math.max(0, Number(ticket.table?.price || 0) * (Number(ticket.quantity) || 0) - (Number(ticket.promotion_amount) || 0))
    addPaymentAmount(ticket.payment_method_id, ticket.payment_method?.name, ticketAmount)
  })

  const paymentMethodAccounting = [...accountingByPaymentMethod.values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))

  const statusBadge = (status: TicketStatus) => {
    const map = {
      pending: { class: 'badge-pending', label: 'En attente' },
      approved: { class: 'badge-approved', label: 'Validé' },
      rejected: { class: 'badge-rejected', label: 'Refusé' },
      used: { class: 'badge-used', label: 'Utilisé' },
    }
    return map[status]
  }
 const Navigate = useNavigate();

  const openTicket = (token: string) => {
    Navigate(`/ticket/${token}`);
  }

  const exportRows = filtered.map(ticket => [
    ticket.full_name,
    ticket.phone,
    ticket.table?.name || '—',
    ticket.payment_method?.name || '—',
    String(getTicketSeatCount(ticket, ticketTypes)),
    `${Number(ticket.promotion_amount || 0).toLocaleString('fr-FR')} F`,
    statusBadge(ticket.status).label,
    new Date(ticket.created_at).toLocaleString('fr-FR'),
  ])
  const exportHeaders = ['Nom', 'Téléphone', 'Table', 'Paiement', 'Places', 'PROMO', 'Statut', 'Date']
  const exportDate = new Date().toLocaleString('fr-FR')
  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!)
  const exportFilename = `billets-${new Date().toISOString().slice(0, 10)}`

  const exportPDF = () => {
    setExportError(null)
    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      setExportError('Autorisez les fenêtres pop-up pour générer le PDF.')
      return
    }

    const tableRows = exportRows.map(row => `
      <tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>
    `).join('')

    printWindow.document.write(`<!doctype html>
      <html lang="fr">
        <head>
          <meta charset="utf-8">
          <title>${exportFilename}</title>
          <style>
            * { box-sizing: border-box; }
            body { margin: 0; padding: 36px; color: #172033; font: 13px Arial, sans-serif; }
            header { padding: 28px 30px; border-radius: 14px; color: white; background: #172554; }
            header p { margin: 0 0 8px; color: #bfdbfe; font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; }
            header h1 { margin: 0; font-size: 27px; }
            header span { display: block; margin-top: 10px; color: #dbeafe; font-size: 12px; }
            .summary { display: flex; justify-content: space-between; margin: 20px 0 14px; color: #475569; font-size: 12px; }
            table { width: 100%; border-collapse: collapse; }
            th { padding: 11px 9px; color: white; background: #2563eb; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .5px; }
            td { padding: 11px 9px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
            tbody tr:nth-child(even) { background: #f8fafc; }
            @page { size: landscape; margin: 12mm; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>
          <header><p>Rapport événement</p><h1>Liste des billets</h1><span>Export généré le ${escapeHtml(exportDate)}</span></header>
          <div class="summary"><strong>${exportRows.length} billet(s)</strong><span>Vue filtrée de la gestion des billets</span></div>
          <table><thead><tr>${exportHeaders.map(header => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${tableRows || `<tr><td colspan="${exportHeaders.length}">Aucun billet à afficher.</td></tr>`}</tbody></table>
          <script>window.onload = () => window.setTimeout(() => window.print(), 250)</script>
        </body>
      </html>`)
    printWindow.document.close()
  }

  const exportPNG = () => {
    setExportError(null)
    try {
      const columnWidths = [250, 170, 170, 175, 100, 100, 145, 220]
      const width = columnWidths.reduce((sum, columnWidth) => sum + columnWidth, 0) + 80
      const headerHeight = 62
      const rowHeight = 72
      const topHeight = 220
      const height = topHeight + headerHeight + Math.max(exportRows.length, 1) * rowHeight + 36
      const scale = 2
      const canvas = document.createElement('canvas')
      canvas.width = width * scale
      canvas.height = height * scale
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas indisponible')
      context.scale(scale, scale)

      context.fillStyle = '#f1f5f9'
      context.fillRect(0, 0, width, height)
      context.fillStyle = '#172554'
      context.fillRect(0, 0, width, 170)
      context.fillStyle = '#bfdbfe'
      context.font = '700 15px Arial'
      context.fillText('RAPPORT ÉVÉNEMENT', 38, 42)
      context.fillStyle = '#ffffff'
      context.font = '700 34px Arial'
      context.fillText('Liste des billets', 38, 91)
      context.fillStyle = '#dbeafe'
      context.font = '16px Arial'
      context.fillText(`Export généré le ${exportDate}`, 38, 126)

      context.fillStyle = '#ffffff'
      context.beginPath()
      context.roundRect(24, 188, width - 48, height - 212, 14)
      context.fill()
      context.fillStyle = '#334155'
      context.font = '700 17px Arial'
      context.fillText(`${exportRows.length} billet(s)`, 46, 218)

      const tableTop = topHeight
      context.fillStyle = '#2563eb'
      context.fillRect(24, tableTop, width - 48, headerHeight)
      context.font = '700 13px Arial'
      context.fillStyle = '#ffffff'
      let x = 40
      exportHeaders.forEach((header, index) => {
        context.fillText(header.toLocaleUpperCase('fr-FR'), x, tableTop + 37)
        x += columnWidths[index]
      })

      const rowsToDraw = exportRows.length ? exportRows : [['Aucun billet à afficher.', '', '', '', '', '', '', '']]
      rowsToDraw.forEach((row, rowIndex) => {
        const rowTop = tableTop + headerHeight + rowIndex * rowHeight
        if (rowIndex % 2 === 1) {
          context.fillStyle = '#f8fafc'
          context.fillRect(24, rowTop, width - 48, rowHeight)
        }
        context.strokeStyle = '#e2e8f0'
        context.beginPath()
        context.moveTo(24, rowTop + rowHeight)
        context.lineTo(width - 24, rowTop + rowHeight)
        context.stroke()

        x = 40
        row.forEach((cell, columnIndex) => {
          const maxChars = Math.max(12, Math.floor((columnWidths[columnIndex] - 22) / 8))
          const lines = cell.match(new RegExp(`.{1,${maxChars}}`, 'gu')) || ['']
          context.fillStyle = columnIndex === 6 && cell === 'Validé' ? '#15803d' : '#1e293b'
          context.font = columnIndex === 6 ? '600 13px Arial' : '13px Arial'
          lines.slice(0, 2).forEach((line, lineIndex) => {
            context.fillText(line, x, rowTop + 30 + lineIndex * 19)
          })
          x += columnWidths[columnIndex]
        })
      })

      canvas.toBlob(blob => {
        if (!blob) {
          setExportError('Impossible de générer l’image PNG.')
          return
        }
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `${exportFilename}.png`
        anchor.click()
        URL.revokeObjectURL(url)
      }, 'image/png')
    } catch (error) {
      setExportError(error instanceof Error ? `Impossible de générer l’image PNG : ${error.message}` : 'Impossible de générer l’image PNG.')
    }
  }

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{view === 'reservations' ? 'Réservations' : 'Billets'}</h1>
          <p className="text-gray-500 text-sm mt-1">
            {view === 'reservations'
              ? 'Consultez les demandes et validez les paiements.'
              : 'Billets émis et comptabilité par type de table.'}
          </p>
        </div>
        {view === 'tickets' && (
          <div className="flex flex-wrap gap-2 self-start">
            <button onClick={exportPDF} className="btn-secondary flex items-center gap-2">
              <FileText className="w-4 h-4" />
              Exporter PDF
            </button>
            <button onClick={exportPNG} className="btn-secondary flex items-center gap-2">
              <ImageIcon className="w-4 h-4" />
              Exporter PNG
            </button>
          </div>
        )}
      </div>

      {view === 'tickets' && exportError && (
        <div role="alert" className="mb-5 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700">{exportError}</div>
      )}

      {view === 'reservations' && requestError && <div role="alert" className="mb-5 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700">{requestError}</div>}

      {view === 'reservations' && <div className="card mb-6 overflow-hidden">
        <div className="border-b border-gray-100 p-4 sm:p-5">
          <h2 className="font-semibold text-gray-900">Demandes de réservation</h2>
          <p className="mt-1 text-sm text-gray-500">Les demandes en attente ne possèdent pas encore de billet ni de QR code.</p>
        </div>
        {requestsLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary-600" /></div>
        ) : requests.length === 0 ? (
          <p className="p-6 text-center text-sm text-gray-500">Aucune demande enregistrée.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">Client</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">Réservation</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">Statut</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {requests.map(request => {
                  const proofUrl = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(request.payment_proof_path).data.publicUrl
                  const qrToken = request.ticket?.qr_token
                  const decisionEmail = request.status !== 'pending'
                    ? (() => {
                        const approved = request.status === 'approved'
                        const subject = approved
                          ? 'Votre demande de billet a été validée'
                          : 'Votre demande de billet a été refusée'
                        const ticketUrl = qrToken
                          ? `${window.location.origin}/ticket/${encodeURIComponent(qrToken)}`
                          : null
                        const pdfUrl = qrToken
                          ? `${supabaseUrl}/functions/v1/download-ticket-pdf?token=${encodeURIComponent(qrToken)}`
                          : null
                        const body = [
                          `Bonjour ${request.full_name},`,
                          '',
                          approved
                            ? 'Votre demande de billet a été validée par l’administration.'
                            : 'Votre demande de billet a été refusée par l’administration.',
                          request.admin_notes ? `Motif : ${request.admin_notes}` : '',
                          approved && ticketUrl ? `Consulter votre billet : ${ticketUrl}` : '',
                          approved && pdfUrl ? `Télécharger le billet PDF : ${pdfUrl}` : '',
                          '',
                          'Cordialement,',
                          'L’équipe de l’événement',
                        ].filter(Boolean).join('\n')
                        return `mailto:${encodeURIComponent(request.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
                      })()
                    : null
                  const requestStatus = request.status === 'pending'
                    ? { className: 'badge-pending', label: 'En attente' }
                    : request.status === 'approved'
                      ? { className: 'badge-approved', label: 'Validée' }
                      : { className: 'badge-rejected', label: 'Refusée' }
                  const pushStatus = request.push_status === 'sent'
                    ? 'Notification push envoyée'
                    : request.push_status === 'sending'
                      ? 'Notification push en cours'
                      : request.push_status === 'failed'
                          ? 'Échec d’envoi'
                        : request.push_status === 'pending' && request.status !== 'pending'
                          ? 'Notification push à envoyer'
                          : null

                  return (
                    <tr key={request.id} className="align-top">
                      <td className="px-4 py-4">
                        <p className="font-medium text-gray-900">{request.full_name}</p>
                        <p className="text-sm text-gray-500">{request.phone}</p>
                        <p className="text-sm text-gray-500">{request.email}</p>
                      </td>
                      <td className="px-4 py-4 text-sm text-gray-700">
                        <p>{request.table?.name || 'Table indisponible'} · {request.quantity} place(s)</p>
                        <p className="text-xs text-gray-500">{request.payment_method?.name || 'Paiement indisponible'}</p>
                        <a href={proofUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs text-primary-600 hover:underline">Voir la preuve initiale</a>
                        {request.payment_mode === 'installment' && (
                          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                            <p className="text-xs font-semibold text-amber-900">Versements : {Number(request.approved_amount).toLocaleString('fr-FR')} / {Number(request.target_amount).toLocaleString('fr-FR')} F</p>
                            <p className="mt-1 text-xs text-gray-600">Restant : {Math.max(0, Number(request.target_amount) - Number(request.approved_amount)).toLocaleString('fr-FR')} F</p>
                            {request.tranches?.map(tranche => (
                              <div key={tranche.id} className="mt-2 border-t border-amber-200 pt-2">
                                <div className="flex items-center justify-between gap-2 text-xs"><span>{Number(tranche.amount).toLocaleString('fr-FR')} F</span><span>{tranche.status === 'pending' ? 'En attente' : tranche.status === 'approved' ? 'Validée' : 'Refusée'}</span></div>
                                <a href={supabase.storage.from(STORAGE_BUCKET).getPublicUrl(tranche.payment_proof_path).data.publicUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary-600 hover:underline">Voir la preuve</a>
                                {tranche.status === 'pending' && request.status === 'pending' && (
                                  <div className="mt-2 flex gap-2">
                                    <button type="button" onClick={() => decideTranche(request, tranche.id, 'approved')} disabled={actionLoading} className="btn-success px-2 py-1 text-xs">Valider</button>
                                    <button type="button" onClick={() => decideTranche(request, tranche.id, 'rejected')} disabled={actionLoading} className="btn-danger px-2 py-1 text-xs">Refuser</button>
                                  </div>
                                )}
                                {tranche.status !== 'pending' && (
                                  <div className="mt-2 flex flex-col items-start gap-1">
                                    {tranche.status === 'approved' && (
                                      <div className="flex flex-wrap gap-3">
                                        <a href={`${supabaseUrl}/functions/v1/download-tranche-receipt?token=${encodeURIComponent(tranche.receipt_token)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline"><Download className="h-3 w-3" /> Télécharger le ticket du versement</a>
                                        <Link to={`/payment-receipt/${encodeURIComponent(tranche.receipt_token)}`}  rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline"><Printer className="h-3 w-3" /> Voir / imprimer le ticket</Link>
                                      </div>
                                    )}
                                    <a href={`mailto:${encodeURIComponent(request.email)}?subject=${encodeURIComponent(tranche.status === 'approved' ? 'Versement validé' : 'Versement refusé')}&body=${encodeURIComponent(`Bonjour ${request.full_name},\n\nVotre versement de ${Number(tranche.amount).toLocaleString('fr-FR')} F a été ${tranche.status === 'approved' ? 'validé' : 'refusé'}.\nSolde restant : ${Math.max(0, Number(request.target_amount) - Number(request.approved_amount)).toLocaleString('fr-FR')} F.\n${tranche.status === 'approved' ? `Ticket PDF du versement : ${supabaseUrl}/functions/v1/download-tranche-receipt?token=${encodeURIComponent(tranche.receipt_token)}\n` : ''}${tranche.admin_notes ? `Motif : ${tranche.admin_notes}\n` : ''}\nCordialement,\nL’équipe de l’événement`)}`} className="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline"><Mail className="h-3 w-3" /> Préparer l’email / reçu</a>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        {request.admin_notes && <p className="mt-2 text-xs text-amber-700">{request.admin_notes}</p>}
                        {qrToken && <button onClick={() => openTicket(qrToken)} className="mt-2 block text-xs text-primary-600 hover:underline">Ouvrir le billet émis</button>}
                      </td>
                      <td className="px-4 py-4">
                        <span className={`badge ${requestStatus.className}`}>{requestStatus.label}</span>
                        {pushStatus && <p className={`mt-2 text-xs ${request.push_status === 'failed' ? 'text-red-600' : 'text-gray-500'}`}>{pushStatus}</p>}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap justify-end gap-2">
                          {request.status === 'pending' && request.payment_mode === 'full' && (
                            <>
                              <button onClick={() => decideRequest(request, 'approved')} className="btn-success inline-flex items-center gap-1 px-3 py-2 text-xs" disabled={actionLoading}>
                                <CheckCircle className="h-4 w-4" /> Valider
                              </button>
                              <button onClick={() => decideRequest(request, 'rejected')} className="btn-danger inline-flex items-center gap-1 px-3 py-2 text-xs" disabled={actionLoading}>
                                <XCircle className="h-4 w-4" /> Refuser
                              </button>
                            </>
                          )}
                          {request.status === 'pending' && request.payment_mode === 'installment' && Number(request.approved_amount) < Number(request.target_amount) && (
                            <button onClick={() => openAddInstallment(request)} className="btn-primary px-3 py-2 text-xs" disabled={actionLoading}>
                              Ajouter un versement
                            </button>
                          )}
                          {request.status !== 'pending' && request.push_status !== 'sent' && (
                            <button onClick={() => sendDecisionPush(request.id)} className="btn-secondary px-3 py-2 text-xs" disabled={actionLoading}>
                              Renvoyer la notification push
                            </button>
                          )}
                          {decisionEmail && (
                            <a href={decisionEmail} className="btn-secondary inline-flex items-center gap-1 px-3 py-2 text-xs">
                              <Mail className="h-3.5 w-3.5" /> Préparer l’email
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      }

      {view === 'tickets' && (
      <>
      {(requestsLoadError || ticketsLoadError || upgradeLedgerError) && (
        <div role="alert" className="mb-5 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700">
          Comptabilité indisponible : {requestsLoadError || ticketsLoadError || upgradeLedgerError}
        </div>
      )}
      <section className="card mb-6 overflow-hidden">
        <div className="border-b border-gray-100 p-4 sm:p-5">
          <h2 className="font-semibold text-gray-900">Comptabilité par type de table</h2>
          <p className="mt-1 text-sm text-gray-500">
            Les paiements encaissés incluent les tranches validées, y compris celles des réservations sans billet émis.
          </p>
        </div>
        {requestsLoading || loading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary-600" /></div>
        ) : requestsLoadError || ticketsLoadError || upgradeLedgerError ? (
          <p className="p-6 text-center text-sm text-gray-500">Les données sont incomplètes ; les totaux ne peuvent pas être calculés.</p>
        ) : tableAccounting.length === 0 ? (
          <p className="p-6 text-center text-sm text-gray-500">Aucune comptabilité disponible.</p>
        ) : (
          <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {tableAccounting.map(accounting => (
              <article key={accounting.id} className="rounded-xl border border-gray-200 p-4">
                <h3 className="font-semibold text-gray-900">{accounting.name}</h3>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-gray-500">Billets émis</dt>
                    <dd className="font-semibold text-gray-900">{accounting.issuedTickets}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-gray-500">Places</dt>
                    <dd className="font-semibold text-gray-900">{accounting.places}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-gray-500">Montant total attendu</dt>
                    <dd className="font-semibold text-gray-900">{accounting.expectedAmount.toLocaleString('fr-FR')} F</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-gray-500">Paiements validés / encaissés</dt>
                    <dd className="font-semibold text-green-700">{accounting.collectedAmount.toLocaleString('fr-FR')} F</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="card mb-6 overflow-hidden">
        <div className="border-b border-gray-100 p-4 sm:p-5">
          <h2 className="font-semibold text-gray-900">Montants encaissés par mode de paiement</h2>
          <p className="mt-1 text-sm text-gray-500">
            Total des paiements validés, y compris les tranches approuvées.
          </p>
        </div>
        {requestsLoading || loading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary-600" /></div>
        ) : requestsLoadError || ticketsLoadError || upgradeLedgerError ? (
          <p className="p-6 text-center text-sm text-gray-500">Les données sont incomplètes ; les totaux ne peuvent pas être calculés.</p>
        ) : paymentMethodAccounting.length === 0 ? (
          <p className="p-6 text-center text-sm text-gray-500">Aucun paiement encaissé.</p>
        ) : (
          <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {paymentMethodAccounting.map(accounting => (
              <article key={accounting.id} className="rounded-xl border border-gray-200 p-4">
                <h3 className="font-semibold text-gray-900">{accounting.name}</h3>
                <p className="mt-3 text-xs text-gray-500">Total encaissé</p>
                <p className="mt-1 text-lg font-semibold text-green-700">
                  {accounting.collectedAmount.toLocaleString('fr-FR')} F
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
      {ticketError && <div role="alert" className="mb-5 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700">{ticketError}</div>}

      {/* Filters */}
      <div className="card p-4 mb-6">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="input-field pl-11"
              placeholder="Rechercher par nom, téléphone, QR code..."
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-gray-400" />
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as FilterStatus)}
              className="input-field cursor-pointer"
            >
              <option value="all">Tous les statuts</option>
              <option value="pending">En attente</option>
              <option value="approved">Validés</option>
              <option value="rejected">Refusés</option>
              <option value="used">Utilisés</option>
            </select>
          </div>
          <select
            aria-label="Filtrer par type de table"
            value={tableFilter}
            onChange={event => setTableFilter(event.target.value)}
            className="input-field cursor-pointer sm:max-w-xs"
          >
            <option value="all">Tous les types de table</option>
            {ticketTypes.map(table => <option key={table.id} value={table.id}>{table.name}</option>)}
          </select>
          <select
            aria-label="Filtrer par promotion"
            value={promoFilter}
            onChange={event => setPromoFilter(event.target.value as PromoFilter)}
            className="input-field cursor-pointer sm:max-w-xs"
          >
            <option value="all">Toutes les promos</option>
            <option value="promoted">Avec PROMO</option>
            <option value="not_promoted">Sans PROMO</option>
          </select>
        </div>
      </div>

      {/* Tickets Table */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 text-primary-600 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="text-gray-500">Aucun billet trouvé</p>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-3">Client</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-3">Table</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-3 hidden md:table-cell">Paiement</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-3">Statut</th>
                  <th className="text-right text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {filtered.map(ticket => {
                  const badge = statusBadge(ticket.status)
                  return (
                    <tr key={ticket.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 font-semibold text-sm">
                            {ticket.full_name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-medium text-gray-900 text-sm">{ticket.full_name}</p>
                            <p className="text-xs text-gray-500">{ticket.phone} · {getTicketSeatCount(ticket, ticketTypes)} place(s)</p>
                            {Number(ticket.promotion_amount) > 0 && <p className="text-xs font-semibold text-emerald-700">PROMO · −{Number(ticket.promotion_amount).toLocaleString('fr-FR')} F</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-700">{ticket.table?.name || 'N/A'}</td>
                      <td className="px-6 py-4 text-sm text-gray-700 hidden md:table-cell">{ticket.payment_method?.name || 'N/A'}</td>
                      <td className="px-6 py-4">
                        <span className={`badge ${badge.class}`}>{badge.label}</span>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-1 sm:gap-2 flex-wrap">
                          <button
                            onClick={() => openTicket(ticket.qr_token)}
                            className="p-2 rounded-lg hover:bg-accent-50 text-accent-600 transition-colors"
                            title="Ouvrir et imprimer le billet"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => { setSelectedTicket(ticket); loadProofUrl(ticket.payment_proof_path) }}
                            className="p-2 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors"
                            title="Voir détails"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openTicketEdit(ticket)}
                            className="p-2 rounded-lg hover:bg-primary-50 text-primary-600 transition-colors"
                            title="Modifier le billet"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          {ticket.status === 'pending' && (
                            <>
                              <button
                                onClick={() => updateStatus(ticket, 'approved')}
                                className="btn-success text-xs sm:text-sm flex items-center gap-1 px-2 sm:px-3"
                                disabled={actionLoading}
                              >
                                <CheckCircle className="w-4 h-4" />
                                <span className="hidden sm:inline">Valider</span>
                              </button>
                              <button
                                onClick={() => { setSelectedTicket(ticket); setShowRejectModal(true) }}
                                className="btn-danger text-sm"
                                disabled={actionLoading}
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {ticket.status === 'approved' && (
                            <>
                              <button
                                onClick={() => openUpgradeModal(ticket)}
                                className="btn-primary text-xs sm:text-sm flex items-center gap-1 px-2 sm:px-3"
                                disabled={actionLoading}
                                title="Upgrader le billet avec preuve de paiement"
                              >
                                <ArrowUpCircle className="h-4 w-4" />
                                <span>Upgrade</span>
                              </button>
                              <button
                                onClick={() => updateStatus(ticket, 'pending')}
                                className="btn-secondary text-xs sm:text-sm px-2 sm:px-3"
                                disabled={actionLoading}
                              >
                                <span className="hidden sm:inline">Remettre en attente</span>
                                <span className="sm:hidden">Attente</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedTicket && !showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setSelectedTicket(null)}>
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-4 sm:p-6">
              <div className="flex justify-between items-start mb-4">
                <h2 className="text-lg sm:text-xl font-bold text-gray-900">Détails du billet</h2>
                <button onClick={() => setSelectedTicket(null)} className="text-gray-400 hover:text-gray-600 p-1">
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-1 xs:grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-gray-50">
                    <p className="text-xs text-gray-400">Nom complet</p>
                    <p className="font-medium text-gray-900">{selectedTicket.full_name}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-gray-50">
                    <p className="text-xs text-gray-400">Téléphone</p>
                    <p className="font-medium text-gray-900">{selectedTicket.phone}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-gray-50">
                    <p className="text-xs text-gray-400">Table</p>
                    <p className="font-medium text-gray-900">{selectedTicket.table?.name || 'N/A'}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-gray-50">
                    <p className="text-xs text-gray-400">Mode de paiement</p>
                    <p className="font-medium text-gray-900">{selectedTicket.payment_method?.name || 'N/A'}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-gray-50">
                    <p className="text-xs text-gray-400">Places</p>
                    <p className="font-medium text-gray-900">{getTicketSeatCount(selectedTicket, ticketTypes)}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-gray-50">
                    <p className="text-xs text-gray-400">Total</p>
                    <p className="font-medium text-gray-900">
                      {selectedTicket.table ? (Number(selectedTicket.table.price) * selectedTicket.quantity).toLocaleString() : 0} F
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50">
                    <p className="text-xs text-emerald-700">PROMO</p>
                    <p className="font-medium text-emerald-800">−{Number(selectedTicket.promotion_amount || 0).toLocaleString('fr-FR')} F</p>
                  </div>
                  <div className="p-3 rounded-lg bg-gray-50">
                    <p className="text-xs text-gray-400">Total net</p>
                    <p className="font-medium text-gray-900">
                      {Math.max(0, Number(selectedTicket.table?.price || 0) * selectedTicket.quantity - Number(selectedTicket.promotion_amount || 0)).toLocaleString('fr-FR')} F
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-gray-50">
                  <p className="text-xs text-gray-400 mb-1">Statut</p>
                  <span className={`badge ${statusBadge(selectedTicket.status).class}`}>{statusBadge(selectedTicket.status).label}</span>
                </div>

                {selectedTicket.admin_notes && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                    <p className="text-xs text-amber-600 mb-1">Notes admin</p>
                    <p className="text-sm text-amber-800">{selectedTicket.admin_notes}</p>
                  </div>
                )}

                <div>
                  <p className="text-xs text-gray-400 mb-2">Preuve de paiement</p>
                  {proofUrl ? (
                    <a href={proofUrl} target="_blank" rel="noopener noreferrer" className="block">
                      <img src={proofUrl} alt="Preuve de paiement" className="w-full rounded-lg border border-gray-200 max-h-64 object-contain bg-gray-50" />
                      <p className="text-xs text-primary-600 mt-1 text-center">Cliquez pour agrandir</p>
                    </a>
                  ) : (
                    <p className="text-sm text-gray-400 italic">Aucune preuve fournie</p>
                  )}
                </div>

                <div className="p-3 rounded-lg bg-gray-50">
                  <p className="text-xs text-gray-400">QR Token</p>
                  <p className="font-mono text-xs text-gray-600 break-all">{selectedTicket.qr_token}</p>
                </div>

                {selectedTicket.status === 'pending' && (
                  <div className="flex flex-col sm:flex-row gap-3 pt-2">
                    <button
                      onClick={() => updateStatus(selectedTicket, 'approved')}
                      className="btn-success flex-1 flex items-center justify-center gap-2"
                      disabled={actionLoading}
                    >
                      <CheckCircle className="w-5 h-5" />
                      Valider le paiement
                    </button>
                    <button
                      onClick={() => setShowRejectModal(true)}
                      className="btn-danger flex-1 flex items-center justify-center gap-2"
                      disabled={actionLoading}
                    >
                      <XCircle className="w-5 h-5" />
                      Refuser
                    </button>
                  </div>
                )}
                {selectedTicket.status === 'approved' && (
                  <button
                    onClick={() => openUpgradeModal(selectedTicket)}
                    className="btn-primary w-full flex items-center justify-center gap-2"
                    disabled={actionLoading}
                  >
                    <ArrowUpCircle className="h-5 w-5" />
                    Upgrader le billet
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {editingTicket && selectedTicket && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" onClick={() => { if (!actionLoading) setEditingTicket(false) }}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white" onClick={event => event.stopPropagation()}>
            <div className="p-4 sm:p-6">
              <div className="mb-4 flex items-start justify-between">
                <h2 className="text-lg font-bold text-gray-900">Modifier le billet</h2>
                <button type="button" onClick={() => setEditingTicket(false)} disabled={actionLoading} className="text-gray-400 hover:text-gray-600" aria-label="Fermer">
                  <XCircle className="h-5 w-5" />
                </button>
              </div>
              {ticketEditError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{ticketEditError}</div>}
              <div className="space-y-4">
                <div>
                  <label htmlFor="ticket-edit-name" className="mb-1.5 block text-sm font-medium text-gray-700">Nom complet</label>
                  <input id="ticket-edit-name" value={ticketEditForm.full_name} onChange={event => setTicketEditForm({ ...ticketEditForm, full_name: event.target.value })} className="input-field" disabled={actionLoading} />
                </div>
                <div>
                  <label htmlFor="ticket-edit-phone" className="mb-1.5 block text-sm font-medium text-gray-700">Téléphone</label>
                  <input id="ticket-edit-phone" value={ticketEditForm.phone} onChange={event => setTicketEditForm({ ...ticketEditForm, phone: event.target.value })} className="input-field" disabled={actionLoading} />
                </div>
                <div>
                  <label htmlFor="ticket-edit-table" className="mb-1.5 block text-sm font-medium text-gray-700">Type de billet / table</label>
                  <select id="ticket-edit-table" value={ticketEditForm.table_id} onChange={event => setTicketEditForm({ ...ticketEditForm, table_id: event.target.value })} className="input-field" disabled={actionLoading}>
                    <option value="">Choisir un type</option>
                    {ticketTypes.map(table => <option key={table.id} value={table.id}>{table.name} — {Number(table.price).toLocaleString('fr-FR')} F</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="ticket-edit-quantity" className="mb-1.5 block text-sm font-medium text-gray-700">Quantité de billets</label>
                  <input id="ticket-edit-quantity" type="number" min="1" max="10" step="1" value={ticketEditForm.quantity} onChange={event => setTicketEditForm({ ...ticketEditForm, quantity: Number(event.target.value) })} className="input-field" disabled={actionLoading} />
                  <p className="mt-1 text-xs text-gray-500">Le nombre de places est recalculé selon le type (couple / étudiant).</p>
                </div>
                <div>
                  <label htmlFor="ticket-edit-promo" className="mb-1.5 block text-sm font-medium text-gray-700">PROMO / réduction (F CFA)</label>
                  <input id="ticket-edit-promo" type="number" min="0" max={ticketTypes.find(table => table.id === ticketEditForm.table_id)?.price ? Number(ticketTypes.find(table => table.id === ticketEditForm.table_id)?.price) * ticketEditForm.quantity : undefined} step="0.01" value={ticketEditForm.promotion_amount} onChange={event => setTicketEditForm({ ...ticketEditForm, promotion_amount: event.target.value })} className="input-field" disabled={actionLoading} />
                  <p className="mt-1 text-xs text-gray-500">Remise fixe sur le billet entier. 0 F signifie aucune promotion.</p>
                </div>
                <div>
                  <label htmlFor="ticket-edit-notes" className="mb-1.5 block text-sm font-medium text-gray-700">Notes admin</label>
                  <textarea id="ticket-edit-notes" value={ticketEditForm.admin_notes} onChange={event => setTicketEditForm({ ...ticketEditForm, admin_notes: event.target.value })} className="input-field min-h-24" disabled={actionLoading} />
                </div>
              </div>
              <div className="mt-6 flex gap-3">
                <button type="button" onClick={() => setEditingTicket(false)} className="btn-secondary flex-1" disabled={actionLoading}>Annuler</button>
                <button type="button" onClick={saveTicketEdit} className="btn-primary flex flex-1 items-center justify-center gap-2" disabled={actionLoading}>
                  {actionLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><CheckCircle className="h-4 w-4" /> Enregistrer</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showUpgradeModal && selectedTicket && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
          onClick={() => { if (!actionLoading) setShowUpgradeModal(false) }}
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white" onClick={event => event.stopPropagation()}>
            <div className="p-4 sm:p-6">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">Upgrader le billet</h2>
                  <p className="mt-1 text-sm text-gray-500">{selectedTicket.full_name} · {selectedTicket.table?.name || 'Type actuel indisponible'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUpgradeModal(false)}
                  disabled={actionLoading}
                  className="text-gray-400 hover:text-gray-600"
                  aria-label="Fermer"
                >
                  <XCircle className="h-5 w-5" />
                </button>
              </div>

              {upgradeError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{upgradeError}</div>}

              <div className="mb-4 rounded-lg bg-gray-50 p-3 text-sm">
                <p>Type actuel : <strong>{selectedTicket.table?.name || 'Indisponible'}</strong></p>
                <p>Prix actuel : {((Number(selectedTicket.table?.price) || 0) * selectedTicket.quantity).toLocaleString('fr-FR')} F pour {selectedTicket.quantity} place(s)</p>
              </div>

              <div className="space-y-4">
                <div>
                  <label htmlFor="upgrade-table" className="mb-1.5 block text-sm font-medium text-gray-700">Nouveau type de billet</label>
                  <select
                    id="upgrade-table"
                    value={upgradeTableId}
                    onChange={event => setUpgradeTableId(event.target.value)}
                    className="input-field"
                    disabled={actionLoading}
                  >
                    <option value="">Choisir un type plus cher</option>
                    {ticketTypes
                      .filter(table => table.is_active && Number(table.price) > (Number(selectedTicket.table?.price) || 0))
                      .map(table => (
                        <option key={table.id} value={table.id}>
                          {table.name} — {(Number(table.price) * selectedTicket.quantity).toLocaleString('fr-FR')} F
                        </option>
                      ))}
                  </select>
                  {!ticketTypes.some(table => table.is_active && Number(table.price) > (Number(selectedTicket.table?.price) || 0)) && (
                    <p className="mt-1 text-xs text-amber-700">Aucun type actif plus cher n’est disponible.</p>
                  )}
                  {upgradeTableId && (() => {
                    const targetTable = ticketTypes.find(table => table.id === upgradeTableId)
                    const extraAmount = targetTable
                      ? (Number(targetTable.price) - (Number(selectedTicket.table?.price) || 0)) * selectedTicket.quantity
                      : 0
                    return <p className="mt-1 text-sm font-semibold text-primary-700">Supplément à justifier : {extraAmount.toLocaleString('fr-FR')} F</p>
                  })()}
                </div>

                <div>
                  <label htmlFor="upgrade-payment-method" className="mb-1.5 block text-sm font-medium text-gray-700">Mode de paiement du supplément</label>
                  <select
                    id="upgrade-payment-method"
                    value={upgradePaymentMethodId}
                    onChange={event => setUpgradePaymentMethodId(event.target.value)}
                    className="input-field"
                    disabled={actionLoading}
                  >
                    <option value="">Choisir un mode de paiement</option>
                    {paymentMethods.map(method => <option key={method.id} value={method.id}>{method.name}</option>)}
                  </select>
                </div>

                <div>
                  <label htmlFor="upgrade-proof" className="mb-1.5 block text-sm font-medium text-gray-700">Preuve de paiement (obligatoire)</label>
                  <input
                    id="upgrade-proof"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={event => setUpgradeProof(event.target.files?.[0] || null)}
                    className="input-field"
                    disabled={actionLoading}
                  />
                  <p className="mt-1 text-xs text-gray-500">JPG, PNG, WebP ou PDF · 10 Mo maximum</p>
                  {upgradeProof && <p className="mt-1 text-xs text-gray-600">{upgradeProof.name}</p>}
                </div>
              </div>

              <div className="mt-6 flex gap-3">
                <button type="button" onClick={() => setShowUpgradeModal(false)} className="btn-secondary flex-1" disabled={actionLoading}>Annuler</button>
                <button
                  type="button"
                  onClick={upgradeTicket}
                  className="btn-primary flex flex-1 items-center justify-center gap-2"
                  disabled={actionLoading || !upgradeTableId || !upgradePaymentMethodId || !upgradeProof}
                >
                  {actionLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Upload className="h-4 w-4" /> Confirmer l’upgrade</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {showRejectModal && selectedTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => { setShowRejectModal(false); setRejectNotes('') }}>
          <div className="bg-white rounded-2xl max-w-md w-full" onClick={e => e.stopPropagation()}>
            <div className="p-4 sm:p-6">
              <h2 className="text-lg sm:text-xl font-bold text-gray-900 mb-4">Refuser le billet</h2>
              <p className="text-sm text-gray-500 mb-4">Ajoutez une raison du refus (visible par le client)</p>
              <textarea
                value={rejectNotes}
                onChange={e => setRejectNotes(e.target.value)}
                className="input-field min-h-24"
                placeholder="Ex: Paiement non reçu, montant incorrect..."
              />
              <div className="flex gap-3 mt-4">
                <button onClick={() => { setShowRejectModal(false); setRejectNotes('') }} className="btn-secondary flex-1">
                  Annuler
                </button>
                <button
                  onClick={() => updateStatus(selectedTicket, 'rejected', rejectNotes)}
                  className="btn-danger flex-1"
                  disabled={actionLoading}
                >
                  Confirmer le refus
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </>
      )}
      {installmentRequest && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
          onClick={() => { if (!actionLoading) setInstallmentRequest(null) }}
        >
          <div className="w-full max-w-lg rounded-2xl bg-white" onClick={event => event.stopPropagation()}>
            <div className="p-4 sm:p-6">
              <h2 className="text-lg font-bold text-gray-900">Ajouter un versement</h2>
              <p className="mt-1 text-sm text-gray-500">{installmentRequest.full_name} · {installmentRequest.table?.name || 'Type indisponible'}</p>
              <div className="my-4 rounded-lg bg-gray-50 p-3 text-sm">
                <p>Déjà validé : <strong>{Number(installmentRequest.approved_amount).toLocaleString('fr-FR')} F</strong></p>
                <p>Solde restant : <strong>{Math.max(0, Number(installmentRequest.target_amount) - Number(installmentRequest.approved_amount)).toLocaleString('fr-FR')} F</strong></p>
              </div>
              {installmentError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{installmentError}</div>}
              <div className="space-y-4">
                <div>
                  <label htmlFor="installment-amount" className="mb-1.5 block text-sm font-medium text-gray-700">Montant reçu (F)</label>
                  <input
                    id="installment-amount"
                    type="number"
                    min="0.01"
                    max={Math.max(0, Number(installmentRequest.target_amount) - Number(installmentRequest.approved_amount))}
                    step="0.01"
                    value={installmentAmount}
                    onChange={event => setInstallmentAmount(event.target.value)}
                    className="input-field"
                    disabled={actionLoading}
                  />
                </div>
                <div>
                  <label htmlFor="installment-proof" className="mb-1.5 block text-sm font-medium text-gray-700">Preuve de paiement (obligatoire)</label>
                  <input
                    id="installment-proof"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={event => setInstallmentProof(event.target.files?.[0] || null)}
                    className="input-field"
                    disabled={actionLoading}
                  />
                  <p className="mt-1 text-xs text-gray-500">JPG, PNG, WebP ou PDF · 10 Mo maximum</p>
                  {installmentProof && <p className="mt-1 text-xs text-gray-600">{installmentProof.name}</p>}
                </div>
              </div>
              <div className="mt-6 flex gap-3">
                <button type="button" onClick={() => setInstallmentRequest(null)} className="btn-secondary flex-1" disabled={actionLoading}>Annuler</button>
                <button
                  type="button"
                  onClick={addInstallment}
                  className="btn-primary flex flex-1 items-center justify-center gap-2"
                  disabled={actionLoading || !installmentAmount || !installmentProof}
                >
                  {actionLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Upload className="h-4 w-4" /> Enregistrer le versement</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function AdminReservations() {
  return <AdminTickets view="reservations" />
}
