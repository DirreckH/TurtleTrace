import type { Position, Transaction, PositionBatch } from '../../types'
import type {
  CostMethod,
  LedgerEntry,
  LedgerSource,
  PositionOverlay,
  ImportMergePreview,
} from '../../types/ledger'
import { COST_METHOD_LABELS } from '../../types/ledger'
import { replayTrades, type TradeEvent } from './costBasis'
import {
  DEFAULT_COST_METHOD,
  deleteEntriesByPositionId,
  getAllEntries,
  getAllOverlays,
  getMeta,
  putEntries,
  putOverlays,
  replaceEntriesForPositions,
  setMeta,
} from './ledgerDb'

const COST_METHOD_KEY = 'turtletrace_cost_method'
const POSITIONS_BACKUP_KEY = 'stock-positions'

export { COST_METHOD_LABELS }
export type { CostMethod, ImportMergePreview }

export function buildDedupeKey(entry: Pick<LedgerEntry, 'tradeId' | 'symbol' | 'timestamp' | 'businessType' | 'quantity' | 'price'>): string {
  if (entry.tradeId) return `id:${entry.tradeId}`
  return `f:${entry.symbol}|${entry.timestamp}|${entry.businessType}|${entry.quantity}|${entry.price}`
}

export function getCostMethod(): CostMethod {
  const saved = localStorage.getItem(COST_METHOD_KEY)
  if (saved === 'movingAverage' || saved === 'netDilution') return saved
  return DEFAULT_COST_METHOD
}

export async function setCostMethod(method: CostMethod): Promise<void> {
  localStorage.setItem(COST_METHOD_KEY, method)
  const meta = (await getMeta()) ?? { version: 1, costMethod: method }
  await setMeta({ ...meta, costMethod: method })
}

function transactionToEntry(
  transaction: Transaction,
  position: Position,
  source: LedgerSource
): LedgerEntry {
  const businessType = transaction.type
  const entry: LedgerEntry = {
    id: transaction.id,
    accountId: position.accountId,
    positionId: position.id,
    symbol: position.symbol,
    name: position.name,
    businessType,
    price: transaction.price,
    quantity: transaction.quantity,
    amount: transaction.amount,
    timestamp: transaction.timestamp,
    emotion: transaction.emotion,
    reasons: transaction.reasons,
    batchId: transaction.batchId,
    source,
    dedupeKey: '',
  }
  entry.dedupeKey = buildDedupeKey(entry)
  return entry
}

function collectTransactions(position: Position): Transaction[] {
  const fromBatches = (position.batches ?? []).flatMap((batch) => batch.transactions ?? [])
  const root = position.transactions ?? []
  const seen = new Set<string>()
  const all: Transaction[] = []
  for (const tx of [...root, ...fromBatches]) {
    if (!tx?.id || seen.has(tx.id)) continue
    seen.add(tx.id)
    all.push(tx)
  }
  return all.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))
}

function overlayFromPosition(position: Position): PositionOverlay {
  return {
    positionId: position.id,
    accountId: position.accountId,
    symbol: position.symbol,
    name: position.name,
    currentPrice: position.currentPrice,
    changePercent: position.changePercent,
    high: position.high,
    low: position.low,
    open: position.open,
    batches: position.batches,
  }
}

function toTradeEvents(entries: LedgerEntry[]): TradeEvent[] {
  return entries
    .filter((entry) => entry.businessType === 'buy' || entry.businessType === 'sell')
    .map((entry) => ({
      type: entry.businessType as 'buy' | 'sell',
      price: entry.price,
      quantity: entry.quantity,
      amount: entry.amount,
      fees: entry.fees ?? entry.feeTotal,
    }))
}

function entriesToTransactions(entries: LedgerEntry[]): Transaction[] {
  return entries
    .filter((entry) => entry.businessType === 'buy' || entry.businessType === 'sell')
    .map((entry) => ({
      id: entry.id,
      type: entry.businessType as 'buy' | 'sell',
      price: entry.price,
      quantity: entry.quantity,
      amount: entry.amount,
      timestamp: entry.timestamp,
      emotion: entry.emotion,
      reasons: entry.reasons,
      batchId: entry.batchId,
    }))
}

export function replayEntriesToPosition(
  positionId: string,
  entries: LedgerEntry[],
  overlay: PositionOverlay | undefined,
  method: CostMethod
): Position | null {
  const sorted = [...entries].sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))
  if (sorted.length === 0 && !overlay) return null

  const template = sorted[0]
  const symbol = overlay?.symbol ?? template?.symbol
  const name = overlay?.name ?? template?.name ?? symbol ?? ''
  const accountId = overlay?.accountId ?? template?.accountId
  if (!symbol) return null

  const cost = replayTrades(toTradeEvents(sorted), method)
  const changePercent =
    cost.costPrice > 0 && overlay?.currentPrice
      ? ((overlay.currentPrice - cost.costPrice) / cost.costPrice) * 100
      : overlay?.changePercent ?? 0

  return {
    id: positionId,
    accountId,
    symbol,
    name,
    costPrice: cost.costPrice,
    quantity: cost.quantity,
    currentPrice: overlay?.currentPrice ?? 0,
    changePercent,
    high: overlay?.high,
    low: overlay?.low,
    open: overlay?.open,
    transactions: entriesToTransactions(sorted),
    totalBuyAmount: cost.totalBuyAmount,
    totalSellAmount: cost.totalSellAmount,
    batches: overlay?.batches as PositionBatch[] | undefined,
  }
}

export async function replayAllPositions(method = getCostMethod()): Promise<Position[]> {
  const [entries, overlays] = await Promise.all([getAllEntries(), getAllOverlays()])
  const byPosition = new Map<string, LedgerEntry[]>()
  for (const entry of entries) {
    const key = entry.positionId || `${entry.accountId ?? 'default'}:${entry.symbol}`
    const list = byPosition.get(key) ?? []
    list.push(entry)
    byPosition.set(key, list)
  }
  const overlayMap = new Map(overlays.map((item) => [item.positionId, item]))

  const positionIds = new Set([...byPosition.keys(), ...overlayMap.keys()])
  const positions: Position[] = []
  for (const positionId of positionIds) {
    const replayed = replayEntriesToPosition(
      positionId,
      byPosition.get(positionId) ?? [],
      overlayMap.get(positionId),
      method
    )
    if (replayed) positions.push(replayed)
  }
  return positions
}

function positionsToEntries(positions: Position[], source: LedgerSource): LedgerEntry[] {
  const entries: LedgerEntry[] = []
  for (const position of positions) {
    const transactions = collectTransactions(position)
    if (transactions.length === 0 && position.quantity > 0) {
      const opening: LedgerEntry = {
        id: `${position.id}-opening`,
        accountId: position.accountId,
        positionId: position.id,
        symbol: position.symbol,
        name: position.name,
        businessType: 'buy',
        price: position.costPrice,
        quantity: position.quantity,
        amount: position.costPrice * position.quantity,
        timestamp: 0,
        note: '由旧持仓快照生成的期初买入',
        source: 'opening',
        dedupeKey: '',
      }
      opening.dedupeKey = buildDedupeKey(opening)
      entries.push(opening)
      continue
    }
    for (const transaction of transactions) {
      entries.push(transactionToEntry(transaction, position, source))
    }
  }
  return entries
}

function loadLegacyPositions(): Position[] {
  const saved = localStorage.getItem(POSITIONS_BACKUP_KEY)
  if (!saved) return []
  try {
    const parsed = JSON.parse(saved) as Position[]
    return Array.isArray(parsed) ? parsed : []
  } catch (error) {
    console.error('Failed to parse legacy positions:', error)
    return []
  }
}

function saveLegacyBackup(positions: Position[]): void {
  // 只做备份，空列表时也保留键，避免初始化竞态把数据删掉
  localStorage.setItem(POSITIONS_BACKUP_KEY, JSON.stringify(positions))
}

export async function bootstrapLedger(): Promise<Position[]> {
  const meta = await getMeta()
  const method = meta?.costMethod ?? getCostMethod()
  localStorage.setItem(COST_METHOD_KEY, method)

  if (!meta?.migratedAt) {
    const legacy = loadLegacyPositions()
    if (legacy.length > 0) {
      await putEntries(positionsToEntries(legacy, 'migration'))
      await putOverlays(legacy.map(overlayFromPosition))
    }
    await setMeta({
      version: 1,
      migratedAt: Date.now(),
      costMethod: method,
    })
  }

  const positions = await replayAllPositions(method)
  if (positions.length > 0) {
    saveLegacyBackup(positions)
  } else {
    const legacy = loadLegacyPositions()
    if (legacy.length > 0) return legacy
  }
  return positions
}

export async function syncPositionsToLedger(positions: Position[]): Promise<Position[]> {
  const method = getCostMethod()
  const currentIds = positions.map((position) => position.id)
  const overlays = await getAllOverlays()
  const removedIds = overlays
    .map((overlay) => overlay.positionId)
    .filter((id) => !currentIds.includes(id))

  await replaceEntriesForPositions(currentIds, positionsToEntries(positions, 'manual'))
  for (const removedId of removedIds) {
    await deleteEntriesByPositionId(removedId)
  }
  await putOverlays(positions.map(overlayFromPosition))

  const replayed = await replayAllPositions(method)
  // 保留本次传入的现价等行情字段（重放时已写入 overlay）
  saveLegacyBackup(replayed)
  return replayed
}

export function previewMergePositions(
  existing: Position[],
  incoming: Position[]
): ImportMergePreview {
  const existingTx = new Set(
    existing.flatMap((position) => collectTransactions(position)).map((tx) => tx.id)
  )
  const existingSymbols = new Set(existing.map((position) => `${position.accountId ?? ''}:${position.symbol}`))

  let incomingTransactions = 0
  let newTransactions = 0
  let duplicateTransactions = 0
  let newPositions = 0

  for (const position of incoming) {
    const key = `${position.accountId ?? ''}:${position.symbol}`
    if (!existingSymbols.has(key) && !existing.some((item) => item.id === position.id)) {
      newPositions += 1
    }
    for (const transaction of collectTransactions(position)) {
      incomingTransactions += 1
      if (existingTx.has(transaction.id)) duplicateTransactions += 1
      else newTransactions += 1
    }
  }

  return {
    incomingPositions: incoming.length,
    incomingTransactions,
    newPositions,
    newTransactions,
    duplicateTransactions,
    positions: incoming,
  }
}

export function mergePositions(existing: Position[], incoming: Position[]): Position[] {
  const byId = new Map(existing.map((position) => [position.id, position]))
  const bySymbol = new Map(
    existing.map((position) => [`${position.accountId ?? ''}:${position.symbol}`, position])
  )

  const next = [...existing]

  for (const incomingPosition of incoming) {
    const symbolKey = `${incomingPosition.accountId ?? ''}:${incomingPosition.symbol}`
    const target = byId.get(incomingPosition.id) ?? bySymbol.get(symbolKey)
    if (!target) {
      next.push(incomingPosition)
      byId.set(incomingPosition.id, incomingPosition)
      bySymbol.set(symbolKey, incomingPosition)
      continue
    }

    const seen = new Set(collectTransactions(target).map((tx) => tx.id))
    const mergedTx = [...(target.transactions ?? [])]
    for (const transaction of collectTransactions(incomingPosition)) {
      if (seen.has(transaction.id)) continue
      seen.add(transaction.id)
      mergedTx.push(transaction)
    }
    mergedTx.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))

    const merged: Position = {
      ...target,
      name: incomingPosition.name || target.name,
      currentPrice: incomingPosition.currentPrice || target.currentPrice,
      high: incomingPosition.high ?? target.high,
      low: incomingPosition.low ?? target.low,
      open: incomingPosition.open ?? target.open,
      batches: incomingPosition.batches ?? target.batches,
      transactions: mergedTx,
    }
    const idx = next.findIndex((item) => item.id === target.id)
    next[idx] = merged
  }

  return next
}

export async function listEntries(): Promise<LedgerEntry[]> {
  return getAllEntries()
}

export function entriesFromPositions(positions: Position[]): LedgerEntry[] {
  return positionsToEntries(positions, 'manual')
}
