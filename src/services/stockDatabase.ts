// 本地股票 / ETF 数据库服务
import stockDatabaseJson from '../data/stock-database.json'
import etfDatabaseJson from '../data/etf-database.json'

const stockData = stockDatabaseJson as unknown[]
const etfData = etfDatabaseJson as unknown[]

// 股票基本信息接口
export interface StockBasicInfo {
  ts_code: string      // 代码，如 "000001.SZ" 或 "510300.SH"
  symbol: string       // 六位代码，如 "000001"
  name: string         // 名称，如 "平安银行" 或 "沪深300ETF华泰柏瑞"
  area: string         // 地区
  industry: string     // 行业或基金类型
  cnspell: string      // 拼音缩写
  market: string       // 市场（主板/创业板/科创板/ETF 等）
  list_date: string    // 上市日期
  exchange: string     // 交易所
  list_status: string  // 上市状态 (L=上市, D=退市, P=暂停上市)
  security_type?: 'STOCK' | 'ETF'
}

// 搜索结果
export interface SearchResult extends StockBasicInfo {
  matchType: 'code' | 'name' | 'pinyin'  // 匹配类型
}

// 数据库中所有证券的缓存
let allStocks: StockBasicInfo[] = []

function withSecurityType(item: StockBasicInfo): StockBasicInfo {
  if (item.security_type) return item
  if (item.market === 'ETF') return { ...item, security_type: 'ETF' }
  return { ...item, security_type: 'STOCK' }
}

// 初始化数据库
function initDatabase() {
  if (allStocks.length === 0) {
    const merged = [...(stockData as StockBasicInfo[]), ...(etfData as StockBasicInfo[])]
    const listed = merged.filter(s => s.list_status === 'L').map(withSecurityType)
    const seen = new Set<string>()
    allStocks = []
    for (const item of listed) {
      if (seen.has(item.ts_code)) continue
      seen.add(item.ts_code)
      allStocks.push(item)
    }
  }
}

export function isEtf(codeOrInfo: string | Pick<StockBasicInfo, 'security_type' | 'market' | 'ts_code' | 'symbol'>): boolean {
  if (typeof codeOrInfo !== 'string') {
    if (codeOrInfo.security_type === 'ETF' || codeOrInfo.market === 'ETF') return true
    return isEtf(codeOrInfo.ts_code || codeOrInfo.symbol)
  }
  initDatabase()
  const info = getStockInfo(codeOrInfo)
  if (info) return info.security_type === 'ETF' || info.market === 'ETF'
  const code = codeOrInfo.split('.')[0]
  return /^(15[89]|51[0-8]|52[0-9]|53[0-9]|56[0-3]|58[0-9]|551)\d{3}$/.test(code)
}

// 搜索股票（支持代码、名称、拼音搜索）
export function searchStocks(query: string, limit: number = 20): SearchResult[] {
  initDatabase()

  if (!query || query.trim().length === 0) {
    return []
  }

  const q = query.trim().toLowerCase()

  // 按优先级搜索
  const results: SearchResult[] = []

  // 1. 精确匹配股票代码 (ts_code 或 symbol)
  for (const stock of allStocks) {
    if (stock.ts_code.toLowerCase() === q || stock.symbol === q) {
      results.push({ ...stock, matchType: 'code' })
    }
  }

  // 2. 精确匹配名称
  for (const stock of allStocks) {
    if (stock.name === query) {
      if (!results.find(r => r.ts_code === stock.ts_code)) {
        results.push({ ...stock, matchType: 'name' })
      }
    }
  }

  // 3. 前缀匹配代码
  for (const stock of allStocks) {
    if (stock.ts_code.toLowerCase().startsWith(q) || stock.symbol.startsWith(q)) {
      if (!results.find(r => r.ts_code === stock.ts_code)) {
        results.push({ ...stock, matchType: 'code' })
      }
    }
  }

  // 4. 前缀匹配拼音
  for (const stock of allStocks) {
    if (stock.cnspell.toLowerCase().startsWith(q)) {
      if (!results.find(r => r.ts_code === stock.ts_code)) {
        results.push({ ...stock, matchType: 'pinyin' })
      }
    }
  }

  // 5. 包含匹配名称
  for (const stock of allStocks) {
    if (stock.name.includes(query)) {
      if (!results.find(r => r.ts_code === stock.ts_code)) {
        results.push({ ...stock, matchType: 'name' })
      }
    }
  }

  // 6. 包含匹配拼音
  for (const stock of allStocks) {
    if (stock.cnspell.toLowerCase().includes(q)) {
      if (!results.find(r => r.ts_code === stock.ts_code)) {
        results.push({ ...stock, matchType: 'pinyin' })
      }
    }
  }

  // 按匹配类型和代码排序
  const sorted = results.sort((a, b) => {
    const matchTypeOrder = { code: 0, name: 1, pinyin: 2 }
    const typeDiff = matchTypeOrder[a.matchType] - matchTypeOrder[b.matchType]
    if (typeDiff !== 0) return typeDiff

    // 同类型按代码排序
    return a.ts_code.localeCompare(b.ts_code)
  })

  return sorted.slice(0, limit)
}

// 根据股票代码获取股票信息
export function getStockInfo(tsCode: string): StockBasicInfo | null {
  initDatabase()
  return allStocks.find(s => s.ts_code === tsCode || s.symbol === tsCode) || null
}

// 根据股票代码获取股票名称
export function getStockName(tsCode: string): string | null {
  const stock = getStockInfo(tsCode)
  return stock?.name || null
}

// 获取支持的股票列表（用于建议）
export function getPopularStocks(limit: number = 10): SearchResult[] {
  initDatabase()
  const popularCodes = [
    '600519.SH', // 贵州茅台
    '000858.SZ', // 五粮液
    '510300.SH', // 沪深300ETF华泰柏瑞
    '159915.SZ', // 创业板ETF易方达
    '600036.SH', // 招商银行
    '000001.SZ', // 平安银行
    '510050.SH', // 上证50ETF华夏
    '588000.SH', // 科创50ETF华夏
    '601318.SH', // 中国平安
    '000333.SZ', // 美的集团
    '600276.SH', // 恒瑞医药
    '300059.SZ', // 东方财富
    '159919.SZ', // 沪深300ETF易方达
    '513100.SH', // 纳指ETF国泰
    '600900.SH', // 长江电力
    '002594.SZ', // 比亚迪
  ]

  const results: SearchResult[] = []
  for (const code of popularCodes) {
    const stock = getStockInfo(code)
    if (stock) {
      results.push({ ...stock, matchType: 'code' })
    }
  }

  return results.slice(0, limit)
}

// 按行业获取股票
export function getStocksByIndustry(industry: string, limit: number = 20): StockBasicInfo[] {
  initDatabase()
  return allStocks
    .filter(s => s.industry === industry)
    .slice(0, limit)
}

// 获取所有行业列表
export function getIndustries(): string[] {
  initDatabase()
  const industries = new Set(allStocks.map(s => s.industry))
  return Array.from(industries).sort()
}

// 获取数据库统计信息
export function getDatabaseStats() {
  initDatabase()
  const industries = getIndustries()
  const exchanges = new Set(allStocks.map(s => s.exchange))
  const totalEtfs = allStocks.filter(s => s.security_type === 'ETF' || s.market === 'ETF').length

  return {
    totalStocks: allStocks.length,
    totalEtfs,
    industries: industries.length,
    exchanges: exchanges.size,
    exchangeList: Array.from(exchanges),
  }
}
