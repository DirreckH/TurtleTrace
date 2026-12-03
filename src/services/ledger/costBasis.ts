import type { CostMethod, CostState, TradeFees } from '../../types/ledger'

export function sumFees(fees?: TradeFees | number): number {
  if (fees == null) return 0
  if (typeof fees === 'number') return fees
  return (fees.commission ?? 0) + (fees.stampTax ?? 0) + (fees.transferFee ?? 0) + (fees.other ?? 0)
}

export function emptyCostState(): CostState {
  return {
    quantity: 0,
    costPrice: 0,
    totalBuyAmount: 0,
    totalSellAmount: 0,
    realizedPnl: 0,
  }
}

export interface TradeEvent {
  type: 'buy' | 'sell'
  price: number
  quantity: number
  amount?: number
  fees?: TradeFees | number
}

/**
 * 将一笔买卖应用到成本状态。
 * netDilution：与改造前 PositionManager.calculateCostPrice 一致，手续费不进入成本。
 * movingAverage：买入费用摊入成本，卖出按当前成本结转已实现盈亏并扣除卖出费用。
 */
export function applyTrade(state: CostState, trade: TradeEvent, method: CostMethod): CostState {
  const amount = trade.amount ?? trade.price * trade.quantity
  const fees = sumFees(trade.fees)

  if (trade.type === 'buy') {
    const newQty = state.quantity + trade.quantity
    const newBuy = state.totalBuyAmount + amount
    let costPrice = state.costPrice
    if (method === 'movingAverage') {
      const oldCostValue = state.costPrice * state.quantity
      costPrice = newQty > 0 ? (oldCostValue + amount + fees) / newQty : 0
    } else if (newQty > 0) {
      costPrice = (newBuy - state.totalSellAmount) / newQty
    } else {
      costPrice = 0
    }
    return {
      quantity: newQty,
      costPrice,
      totalBuyAmount: newBuy,
      totalSellAmount: state.totalSellAmount,
      realizedPnl: state.realizedPnl,
    }
  }

  const newSell = state.totalSellAmount + amount
  const newQty = state.quantity - trade.quantity
  let costPrice = state.costPrice
  let realizedPnl = state.realizedPnl

  if (method === 'movingAverage') {
    const closedQty = Math.min(trade.quantity, state.quantity)
    realizedPnl += (trade.price - state.costPrice) * closedQty - fees
    costPrice = newQty > 0 ? state.costPrice : 0
  } else {
    costPrice = newQty > 0 ? (state.totalBuyAmount - newSell) / newQty : 0
    if (newQty <= 0) {
      realizedPnl = newSell - state.totalBuyAmount
    }
  }

  return {
    quantity: newQty,
    costPrice,
    totalBuyAmount: state.totalBuyAmount,
    totalSellAmount: newSell,
    realizedPnl,
  }
}

export function replayTrades(trades: TradeEvent[], method: CostMethod): CostState {
  return trades.reduce((state, trade) => applyTrade(state, trade, method), emptyCostState())
}

/** 与改造前一致的净额摊薄公式，供 UI 增量计算复用 */
export function calculateNetDilutionCost(
  totalBuyAmount: number,
  totalSellAmount: number,
  quantity: number
): number {
  if (quantity <= 0) return 0
  return (totalBuyAmount - totalSellAmount) / quantity
}
