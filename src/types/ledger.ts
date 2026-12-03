/** 成本口径 */
export type CostMethod = 'netDilution' | 'movingAverage'

export const COST_METHOD_LABELS: Record<CostMethod, { name: string; description: string }> = {
  netDilution: {
    name: '净额摊薄（做T降成本）',
    description: '成本 = (累计买入金额 - 累计卖出金额) / 剩余数量。卖出盈利会打薄剩余成本，与改造前口径一致。',
  },
  movingAverage: {
    name: '移动加权平均',
    description: '买入按金额（含费用）摊入成本；卖出按当前成本结转，并单独记录已实现盈亏。更适合和交割单对账。',
  },
}

/** 流水业务类型。买卖以外的类型预留给分红、转送等公司行为。 */
export type LedgerBusinessType =
  | 'buy'
  | 'sell'
  | 'dividend'
  | 'bonus'
  | 'allotment'
  | 'fee'
  | 'transfer_in'
  | 'transfer_out'

export type LedgerSource =
  | 'manual'
  | 'migration'
  | 'import-json'
  | 'import-csv'
  | 'import-screenshot'
  | 'opening'

export interface TradeFees {
  commission?: number
  stampTax?: number
  transferFee?: number
  other?: number
}

export interface LedgerEntry {
  id: string
  accountId?: string
  positionId?: string
  symbol: string
  name: string
  businessType: LedgerBusinessType
  price: number
  quantity: number
  amount: number
  fees?: TradeFees
  feeTotal?: number
  timestamp: number
  tradeId?: string
  contractId?: string
  note?: string
  emotion?: { id: string; name: string; color: string }
  reasons?: { id: string; name: string; color: string }[]
  batchId?: string
  source: LedgerSource
  dedupeKey: string
}

/** 持仓上不适合由流水重放得到的字段，单独保存 */
export interface PositionOverlay {
  positionId: string
  accountId?: string
  symbol: string
  name: string
  currentPrice: number
  changePercent: number
  high?: number
  low?: number
  open?: number
  // batches 结构与现有 PositionBatch 一致，这里用宽松类型以免和 types/index 循环引用
  batches?: unknown[]
}

export interface LedgerMeta {
  version: number
  migratedAt?: number
  costMethod: CostMethod
}

export interface CostState {
  quantity: number
  costPrice: number
  totalBuyAmount: number
  totalSellAmount: number
  realizedPnl: number
}

export interface ImportMergePreview {
  incomingPositions: number
  incomingTransactions: number
  newPositions: number
  newTransactions: number
  duplicateTransactions: number
  positions: unknown[]
}
