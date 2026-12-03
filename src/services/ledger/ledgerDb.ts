import type { LedgerEntry, LedgerMeta, PositionOverlay, CostMethod } from '../../types/ledger'

const DB_NAME = 'turtletrace-ledger'
const DB_VERSION = 1

const STORE_ENTRIES = 'entries'
const STORE_OVERLAYS = 'overlays'
const STORE_META = 'meta'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const entries = db.createObjectStore(STORE_ENTRIES, { keyPath: 'id' })
        entries.createIndex('timestamp', 'timestamp')
        entries.createIndex('symbol', 'symbol')
        entries.createIndex('accountId', 'accountId')
        entries.createIndex('positionId', 'positionId')
        entries.createIndex('dedupeKey', 'dedupeKey', { unique: false })
        entries.createIndex('tradeId', 'tradeId')
      }
      if (!db.objectStoreNames.contains(STORE_OVERLAYS)) {
        db.createObjectStore(STORE_OVERLAYS, { keyPath: 'positionId' })
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

export async function getAllEntries(): Promise<LedgerEntry[]> {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE_ENTRIES, 'readonly')
    const rows = await reqToPromise(tx.objectStore(STORE_ENTRIES).getAll())
    await txDone(tx)
    return (rows as LedgerEntry[]).sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))
  } finally {
    db.close()
  }
}

export async function putEntries(entries: LedgerEntry[]): Promise<void> {
  if (entries.length === 0) return
  const db = await openDb()
  try {
    const tx = db.transaction(STORE_ENTRIES, 'readwrite')
    const store = tx.objectStore(STORE_ENTRIES)
    for (const entry of entries) {
      store.put(entry)
    }
    await txDone(tx)
  } finally {
    db.close()
  }
}

export async function replaceEntriesForPositions(
  positionIds: string[],
  nextEntries: LedgerEntry[]
): Promise<void> {
  const idSet = new Set(positionIds)
  const db = await openDb()
  try {
    const tx = db.transaction(STORE_ENTRIES, 'readwrite')
    const store = tx.objectStore(STORE_ENTRIES)
    const existing = (await reqToPromise(store.getAll())) as LedgerEntry[]
    for (const entry of existing) {
      if (entry.positionId && idSet.has(entry.positionId)) {
        store.delete(entry.id)
      }
    }
    for (const entry of nextEntries) {
      store.put(entry)
    }
    await txDone(tx)
  } finally {
    db.close()
  }
}

export async function deleteEntriesByPositionId(positionId: string): Promise<void> {
  await replaceEntriesForPositions([positionId], [])
}

export async function getAllOverlays(): Promise<PositionOverlay[]> {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE_OVERLAYS, 'readonly')
    const rows = await reqToPromise(tx.objectStore(STORE_OVERLAYS).getAll())
    await txDone(tx)
    return rows as PositionOverlay[]
  } finally {
    db.close()
  }
}

export async function putOverlays(overlays: PositionOverlay[]): Promise<void> {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE_OVERLAYS, 'readwrite')
    const store = tx.objectStore(STORE_OVERLAYS)
    const existing = (await reqToPromise(store.getAll())) as PositionOverlay[]
    const keep = new Set(overlays.map((o) => o.positionId))
    for (const row of existing) {
      if (!keep.has(row.positionId)) {
        store.delete(row.positionId)
      }
    }
    for (const overlay of overlays) {
      store.put(overlay)
    }
    await txDone(tx)
  } finally {
    db.close()
  }
}

const META_KEY = 'default'

export async function getMeta(): Promise<LedgerMeta | null> {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE_META, 'readonly')
    const row = await reqToPromise(tx.objectStore(STORE_META).get(META_KEY))
    await txDone(tx)
    if (!row) return null
    const { key: _key, ...meta } = row as LedgerMeta & { key: string }
    return meta
  } finally {
    db.close()
  }
}

export async function setMeta(meta: LedgerMeta): Promise<void> {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE_META, 'readwrite')
    tx.objectStore(STORE_META).put({ key: META_KEY, ...meta })
    await txDone(tx)
  } finally {
    db.close()
  }
}

export const DEFAULT_COST_METHOD: CostMethod = 'netDilution'
