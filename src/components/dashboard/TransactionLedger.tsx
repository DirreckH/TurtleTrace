import { useEffect, useMemo, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Input } from '../ui/input'
import { Button } from '../ui/button'
import { Search, ListFilter } from 'lucide-react'
import type { LedgerEntry } from '../../types/ledger'
import { listEntries } from '../../services/ledger'
import { formatCurrency, formatPrice } from '../../lib/utils'

interface TransactionLedgerProps {
  refreshKey?: number
}

function formatTime(timestamp: number): string {
  if (!timestamp) return '期初'
  return new Date(timestamp).toLocaleString('zh-CN')
}

const TYPE_LABEL: Record<string, string> = {
  buy: '买入',
  sell: '卖出',
  dividend: '分红',
  bonus: '送转',
  allotment: '配股',
  fee: '费用',
  transfer_in: '转入',
  transfer_out: '转出',
}

export function TransactionLedger({ refreshKey = 0 }: TransactionLedgerProps) {
  const [entries, setEntries] = useState<LedgerEntry[]>([])
  const [keyword, setKeyword] = useState('')
  const [side, setSide] = useState<'all' | 'buy' | 'sell'>('all')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')

  useEffect(() => {
    let cancelled = false
    listEntries()
      .then((rows) => {
        if (!cancelled) setEntries(rows)
      })
      .catch((error) => {
        console.error('Failed to load ledger entries:', error)
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const fromTs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null
    const toTs = toDate ? new Date(`${toDate}T23:59:59`).getTime() : null
    return entries
      .filter((entry) => {
        if (side !== 'all' && entry.businessType !== side) return false
        if (fromTs != null && entry.timestamp !== 0 && entry.timestamp < fromTs) return false
        if (toTs != null && entry.timestamp > toTs) return false
        if (!kw) return true
        const haystack = `${entry.symbol} ${entry.name} ${entry.note ?? ''} ${entry.tradeId ?? ''}`.toLowerCase()
        return haystack.includes(kw)
      })
      .slice()
      .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
  }, [entries, keyword, side, fromDate, toDate])

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary/10 rounded-lg">
            <ListFilter className="h-5 w-5 text-primary" />
          </div>
          <div>
            <CardTitle>交易流水</CardTitle>
            <CardDescription>
              按代码、名称、日期和方向检索历史成交，用于回看几个月前的操作
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索代码、名称、备注或成交编号"
              className="pl-9"
            />
          </div>
          <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {([
            ['all', '全部'],
            ['buy', '买入'],
            ['sell', '卖出'],
          ] as const).map(([value, label]) => (
            <Button
              key={value}
              type="button"
              variant={side === value ? 'default' : 'outline'}
              onClick={() => setSide(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="text-sm text-muted-foreground">
          共 {filtered.length} 条（全部流水 {entries.length} 条）
        </div>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-surface/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">时间</th>
                <th className="px-3 py-2 text-left font-medium">代码</th>
                <th className="px-3 py-2 text-left font-medium">名称</th>
                <th className="px-3 py-2 text-left font-medium">方向</th>
                <th className="px-3 py-2 text-right font-medium">价格</th>
                <th className="px-3 py-2 text-right font-medium">数量</th>
                <th className="px-3 py-2 text-right font-medium">金额</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                    暂无匹配的流水。买入卖出后会自动记入这里。
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr key={entry.id} className="border-t">
                    <td className="px-3 py-2 whitespace-nowrap">{formatTime(entry.timestamp)}</td>
                    <td className="px-3 py-2 font-mono">{entry.symbol}</td>
                    <td className="px-3 py-2">{entry.name}</td>
                    <td className={`px-3 py-2 ${entry.businessType === 'buy' ? 'text-up' : entry.businessType === 'sell' ? 'text-down' : ''}`}>
                      {TYPE_LABEL[entry.businessType] ?? entry.businessType}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatPrice(entry.price)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{entry.quantity}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatCurrency(entry.amount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  )
}
