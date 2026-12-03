import { useState, useEffect, useCallback, useRef } from 'react'
import { PositionManager } from './components/dashboard/PositionManager'
import { ProfitDashboard } from './components/dashboard/ProfitDashboard'
import { NewsFeed } from './components/dashboard/NewsFeed'
import { DataExport } from './components/dashboard/DataExport'
import { ReviewTab } from './components/dashboard/review/ReviewTab'
import { EventCalendar } from './components/dashboard/eventCalendar/EventCalendar'
import { AccountSwitcher } from './components/dashboard/AccountSwitcher'
import { AccountManager } from './components/dashboard/AccountManager'
import { LineChart, TrendingUp, Newspaper, Database, BookOpen, Menu, X, Wallet, ChevronRight, Building2, CalendarDays } from 'lucide-react'
import { TCalculatorTrigger } from './components/dashboard/TCalculator'
import { WelcomeWizard } from './components/welcome'
import type { Position, ProfitSummary } from './types'
import type { Account } from './types/account'
import { calculateProfitSummary, calculateClearedProfit } from './utils/calculations'
import { formatCurrency, formatPercent } from './lib/utils'
import TurtleTraceLogo from './assets/TurtleTraceLogo.png'
import {
  getAccounts,
  getLastActiveAccount,
  setLastActiveAccount,
  getPositions,
  initializeAccountSystem,
  getAccountStats,
} from './services/accountService'
import { isWelcomeCompleted } from './services/welcomeService'
import { bootstrapLedger, syncPositionsToLedger, mergePositions } from './services/ledger'

function App() {
  // 用于记录上一次的持仓数据，避免重复保存
  // 初始值为 null 表示还未初始化
  const prevPositionsRef = useRef<string | null>(null)
  const ledgerReadyRef = useRef(false)

  // 欢迎页状态
  const [showWelcome, setShowWelcome] = useState(!isWelcomeCompleted())

  // 持仓数据
  const [positions, setPositions] = useState<Position[]>([])
  const [allPositions, setAllPositions] = useState<Position[]>([])  // 所有持仓（未筛选）

  // 账户相关状态
  const [accounts, setAccounts] = useState<Account[]>([])
  const [currentAccountId, setCurrentAccountId] = useState<string | null>(null)  // null 表示全部账户

  // UI 状态
  const [showClearedPositionsInOverview, setShowClearedPositionsInOverview] = useState(false)
  const [showClearedProfitCard, setShowClearedProfitCard] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [summary, setSummary] = useState<ProfitSummary>({
    totalCost: 0,
    totalValue: 0,
    totalProfit: 0,
    totalProfitPercent: 0,
    positions: [],
  })
  const [activeTab, setActiveTab] = useState<'overview' | 'positions' | 'news' | 'data' | 'review' | 'calendar' | 'accounts'>('overview')

  // 初始化账户系统，并将旧持仓迁移到流水账本
  useEffect(() => {
    let cancelled = false

    const { migrated } = initializeAccountSystem()
    if (migrated) {
      console.log('Data migrated to multi-account structure')
    }

    const loadedAccounts = getAccounts()
    setAccounts(loadedAccounts)

    const lastActive = getLastActiveAccount()
    setCurrentAccountId(lastActive.id)

    ;(async () => {
      try {
        const loadedPositions = await bootstrapLedger()
        if (cancelled) return
        setAllPositions(loadedPositions)
        prevPositionsRef.current = JSON.stringify(loadedPositions)
        ledgerReadyRef.current = true
      } catch (error) {
        console.error('Failed to bootstrap ledger, falling back to localStorage:', error)
        if (cancelled) return
        const loadedPositions = getPositions()
        setAllPositions(loadedPositions)
        prevPositionsRef.current = JSON.stringify(loadedPositions)
        ledgerReadyRef.current = true
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  // 根据当前账户筛选持仓
  useEffect(() => {
    if (currentAccountId === null) {
      // 全部账户
      setPositions(allPositions)
    } else {
      // 指定账户
      setPositions(allPositions.filter(p => p.accountId === currentAccountId))
    }
  }, [currentAccountId, allPositions])

  // 计算收益汇总
  useEffect(() => {
    const filteredPositions = showClearedPositionsInOverview
      ? positions
      : positions.filter(p => p.quantity > 0)
    const newSummary = calculateProfitSummary(filteredPositions)

    // 计算清仓股票收益
    const clearedProfit = calculateClearedProfit(positions) ?? undefined

    setSummary({
      ...newSummary,
      clearedProfit,
    })
  }, [positions, showClearedPositionsInOverview])

  // 处理账户切换
  const handleAccountChange = useCallback((accountId: string | null) => {
    setCurrentAccountId(accountId)
    if (accountId) {
      setLastActiveAccount(accountId)
    }
    // 重新加载账户列表（可能账户信息有变化）
    setAccounts(getAccounts())
  }, [])

  // 打开账户管理
  const handleOpenAccountManager = useCallback(() => {
    setActiveTab('accounts')
  }, [])

  // 账户变化后刷新数据
  const handleAccountChangeRefresh = useCallback(() => {
    setAccounts(getAccounts())
    setAllPositions(getPositions())
  }, [])

  // 持仓变化处理
  const handlePositionsChange = useCallback((newPositions: Position[]) => {
    // 获取当前操作的账户ID（全部账户视图时使用默认账户）
    const targetAccountId = currentAccountId || accounts.find(a => a.isDefault)?.id

    if (currentAccountId === null) {
      // 全部账户视图：需要智能合并
      // 1. 保留所有不属于目标账户的持仓
      // 2. 用新持仓替换目标账户的持仓
      const otherAccountPositions = allPositions.filter(
        p => p.accountId !== targetAccountId
      )
      const updatedPositions = newPositions.map(p => ({
        ...p,
        accountId: targetAccountId || p.accountId,
      }))
      setAllPositions([...otherAccountPositions, ...updatedPositions])
    } else {
      // 指定账户视图：合并其他账户的数据
      const otherAccountPositions = allPositions.filter(p => p.accountId !== currentAccountId)
      const updatedPositions = newPositions.map(p => ({
        ...p,
        accountId: currentAccountId,
      }))
      setAllPositions([...otherAccountPositions, ...updatedPositions])
    }
  }, [currentAccountId, allPositions, accounts])

  // 同步到流水账本，并保留 localStorage 备份（不再在空数据时删除）
  useEffect(() => {
    if (!ledgerReadyRef.current) return

    const currentData = JSON.stringify(allPositions)
    if (prevPositionsRef.current === currentData) return
    prevPositionsRef.current = currentData

    localStorage.setItem('stock-positions', currentData)

    let cancelled = false
    ;(async () => {
      try {
        const replayed = await syncPositionsToLedger(allPositions)
        if (cancelled) return
        const replayedData = JSON.stringify(replayed)
        if (replayedData !== currentData) {
          prevPositionsRef.current = replayedData
          setAllPositions(replayed)
        }
      } catch (error) {
        console.error('Failed to sync ledger:', error)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [allPositions])

  // 导入持仓：合并到现有账本，不再整表覆盖
  const handleImportPositions = (importedPositions: Position[]) => {
    const accountId = currentAccountId || accounts.find(a => a.isDefault)?.id
    const positionsWithAccount = importedPositions.map(p => ({
      ...p,
      accountId: accountId || p.accountId,
    }))
    setAllPositions(mergePositions(allPositions, positionsWithAccount))
  }

  // 获取当前显示的持仓市值
  const displayStats = currentAccountId
    ? getAccountStats(currentAccountId, positions)
    : {
        totalProfit: summary.totalProfit,
        profitRate: summary.totalProfitPercent,
      }

  const tabs = [
    { id: 'overview' as const, label: '总览', icon: LineChart },
    { id: 'positions' as const, label: '持仓管理', icon: TrendingUp },
    { id: 'review' as const, label: '复盘管理', icon: BookOpen },
    { id: 'calendar' as const, label: '消息日历', icon: CalendarDays },
    { id: 'news' as const, label: '新闻快讯', icon: Newspaper },
    { id: 'accounts' as const, label: '账户管理', icon: Building2 },
    { id: 'data' as const, label: '设置', icon: Database },
  ]

  // 欢迎页完成处理
  const handleWelcomeComplete = useCallback(() => {
    setShowWelcome(false)
    // 重新加载账户和持仓数据
    setAccounts(getAccounts())
    const lastActive = getLastActiveAccount()
    setCurrentAccountId(lastActive.id)
    setAllPositions(getPositions())
  }, [])

  // 显示欢迎页
  if (showWelcome) {
    return <WelcomeWizard onComplete={handleWelcomeComplete} />
  }

  return (
    <div className="min-h-screen bg-background flex">
      {/* 左侧导航栏 */}
      <aside className={`fixed left-0 top-0 h-screen border-r bg-card flex flex-col transition-all duration-300 z-20 ${
        sidebarOpen ? 'w-64' : 'w-0 overflow-hidden'
      }`}>
        {/* Logo 区域 */}
        <div className="p-6 border-b">
          <div className="flex items-center gap-3">
            <img
              src={TurtleTraceLogo}
              alt="龟迹复盘"
              className="h-10 w-auto"
            />
            <div>
              <h1 className="text-xl font-bold">龟迹复盘</h1>
              <p className="text-xs text-muted-foreground">个人投资组合复盘</p>
            </div>
          </div>
        </div>

        {/* 持仓市值信息 */}
        {positions.length > 0 && (
          <div className="px-6 py-4 border-b bg-surface-hover">
            <div className="flex items-center gap-2 mb-2">
              <Wallet className="h-4 w-4 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">
                {currentAccountId === null ? '全部账户市值' : '持仓市值'}
              </span>
            </div>
            <div className={`text-lg font-bold font-mono tabular-nums ${displayStats.totalProfit >= 0 ? 'text-up' : 'text-down'}`}>
              {displayStats.totalProfit >= 0 ? '+' : ''}
              {formatCurrency(displayStats.totalProfit)}
            </div>
            <div className={`text-sm font-medium ${displayStats.profitRate >= 0 ? 'text-up' : 'text-down'}`}>
              ({displayStats.profitRate >= 0 ? '+' : ''}{formatPercent(displayStats.profitRate)})
            </div>
          </div>
        )}

        {/* 导航菜单 */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto scrollbar-thin">
          {tabs.map(tab => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-lg transition-all duration-200 ${
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-surface-hover hover:text-foreground'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="flex-1 text-left">{tab.label}</span>
                {isActive && <ChevronRight className="h-4 w-4" />}
              </button>
            )
          })}
        </nav>

        {/* 侧边栏底部 */}
        <div className="p-4 border-t text-xs text-muted-foreground">
          <div className="flex items-center justify-center gap-1">
            <span>龟迹复盘</span>
            <span>v1.0</span>
          </div>
        </div>
      </aside>

      {/* 右侧主内容区 */}
      <div className={`flex-1 flex flex-col transition-all duration-300 ${
        sidebarOpen ? 'ml-64' : 'ml-0'
      }`}>
        {/* 顶部栏 */}
        <header className="h-14 border-b bg-card flex items-center justify-between px-4 flex-shrink-0">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-2 hover:bg-surface-hover rounded-lg transition-colors"
            >
              {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            {/* 账户切换器（仅当有多个账户时显示） */}
            {accounts.length > 0 && (
              <AccountSwitcher
                accounts={accounts}
                currentAccountId={currentAccountId}
                onAccountChange={handleAccountChange}
                onOpenManager={handleOpenAccountManager}
              />
            )}

            {/* 做T计算器入口 */}
            <TCalculatorTrigger />
          </div>

          <div className="text-xs text-muted-foreground">
            数据仅供参考，不构成投资建议
          </div>
        </header>

        {/* 主内容 */}
        <main className="flex-1 overflow-y-auto px-6 py-6 scrollbar-thin">
          {activeTab === 'overview' && (
            <ProfitDashboard
              summary={summary}
              showClearedPositions={showClearedPositionsInOverview}
              onToggleClearedPositions={() => setShowClearedPositionsInOverview(!showClearedPositionsInOverview)}
              hasClearedPositions={positions.some(p => p.quantity <= 0)}
              showClearedProfitCard={showClearedProfitCard}
              onToggleClearedProfitCard={() => setShowClearedProfitCard(!showClearedProfitCard)}
            />
          )}

          {activeTab === 'positions' && (
            <PositionManager
              positions={positions}
              onPositionsChange={handlePositionsChange}
              currentAccountId={currentAccountId}
            />
          )}

          {activeTab === 'news' && (
            <NewsFeed symbols={positions.map(p => p.symbol)} />
          )}

          {activeTab === 'review' && (
            <ReviewTab
              currentAccountId={currentAccountId}
              accounts={accounts}
              positions={positions}
              profitSummary={summary}
            />
          )}

          {activeTab === 'calendar' && (
            <EventCalendar />
          )}

          {activeTab === 'accounts' && (
            <AccountManager
              onAccountChange={handleAccountChangeRefresh}
            />
          )}

          {activeTab === 'data' && (
            <DataExport
              positions={allPositions}
              summary={summary}
              onImport={handleImportPositions}
            />
          )}
        </main>
      </div>
    </div>
  )
}

export default App
