import { TableSeat } from '../types'

type TicketForSeatCount = {
  quantity: number
  table?: Pick<TableSeat, 'name' | 'price'> | null
}

const normalizeTableName = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function getTicketSeatCount(ticket: TicketForSeatCount, tables: Pick<TableSeat, 'name' | 'price'>[]) {
  const tableName = normalizeTableName(ticket.table?.name || '')
  const isCoupleOrStudent = tableName.includes('couple') || tableName.includes('etudiant')
  const guestPrices = tables
    .filter(table => normalizeTableName(table.name).includes('invite'))
    .map(table => Number(table.price))
  const isDoubleGuestPrice = guestPrices.some(price =>
    Number.isFinite(price) && Math.abs(Number(ticket.table?.price) - price * 2) < 0.01,
  )

  return (Number(ticket.quantity) || 0) * (isCoupleOrStudent || isDoubleGuestPrice ? 2 : 1)
}
