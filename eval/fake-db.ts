/*
 * An in-memory stand-in for the server's admin() database client, just big enough for decision
 * detection (server/services/intelligence/detect.ts and workspace.ts). It answers the same chained
 * calls (from/select/eq/neq/in/is/order/limit/single/maybeSingle/insert/update/upsert/rpc) from
 * plain arrays, and keeps every write so the eval can score what detection saved.
 */

type Row = Record<string, any>
type Filter = (r: Row) => boolean

export interface FakeDb {
  client: { from: (table: string) => Query; rpc: (fn: string, args: Row) => Promise<{ data: null; error: null }> }
  tables: Record<string, Row[]>
  rpcCalls: { fn: string; args: Row }[]
}

class Query implements PromiseLike<{ data: any; error: any }> {
  private filters: Filter[] = []
  private op: 'select' | 'insert' | 'update' | 'upsert' = 'select'
  private payload: any = null
  private upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {}
  private orderBy: { col: string; ascending: boolean } | null = null
  private max: number | null = null
  private mode: 'many' | 'single' | 'maybe' = 'many'

  constructor(private db: FakeDb, private table: string, private nextId: () => string) {}

  select(_cols?: string) { return this }
  eq(col: string, v: unknown) { this.filters.push((r) => r[col] === v); return this }
  neq(col: string, v: unknown) { this.filters.push((r) => r[col] !== v); return this }
  in(col: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[col])); return this }
  is(col: string, v: unknown) { this.filters.push((r) => (r[col] ?? null) === v); return this }
  order(col: string, opts: { ascending?: boolean } = {}) { this.orderBy = { col, ascending: opts.ascending !== false }; return this }
  limit(n: number) { this.max = n; return this }
  single() { this.mode = 'single'; return this }
  maybeSingle() { this.mode = 'maybe'; return this }
  insert(p: Row | Row[]) { this.op = 'insert'; this.payload = p; return this }
  update(p: Row) { this.op = 'update'; this.payload = p; return this }
  upsert(p: Row | Row[], opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}) { this.op = 'upsert'; this.payload = p; this.upsertOpts = opts; return this }

  then<A = { data: any; error: any }, B = never>(ok?: ((v: { data: any; error: any }) => A | PromiseLike<A>) | null, fail?: ((e: any) => B | PromiseLike<B>) | null) {
    return Promise.resolve().then(() => this.run()).then(ok, fail)
  }

  private rows() { return (this.db.tables[this.table] ??= []) }

  private shape(rows: Row[]) {
    if (this.mode === 'many') return { data: rows, error: null }
    if (rows.length === 1) return { data: rows[0], error: null }
    if (this.mode === 'maybe' && !rows.length) return { data: null, error: null }
    return { data: null, error: { code: 'PGRST116', message: `${rows.length} rows` } }
  }

  private run() {
    const all = this.rows()
    if (this.op === 'insert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((r: Row) => ({ id: this.nextId(), ...structuredClone(r) }))
      all.push(...list)
      return this.shape(list)
    }
    if (this.op === 'upsert') {
      const keys = (this.upsertOpts.onConflict ?? 'id').split(',').map((k) => k.trim())
      const out: Row[] = []
      for (const r of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        const hit = all.find((x) => keys.every((k) => x[k] === r[k]))
        if (hit) { if (!this.upsertOpts.ignoreDuplicates) Object.assign(hit, structuredClone(r)); out.push(hit) }
        else { const row = { id: this.nextId(), ...structuredClone(r) }; all.push(row); out.push(row) }
      }
      return this.shape(out)
    }
    let rows = all.filter((r) => this.filters.every((f) => f(r)))
    if (this.op === 'update') {
      for (const r of rows) Object.assign(r, structuredClone(this.payload))
      return this.shape(rows)
    }
    if (this.orderBy) {
      const { col, ascending } = this.orderBy
      rows = [...rows].sort((a, b) => (String(a[col] ?? '') < String(b[col] ?? '') ? -1 : String(a[col] ?? '') > String(b[col] ?? '') ? 1 : 0) * (ascending ? 1 : -1))
    }
    if (this.max != null) rows = rows.slice(0, this.max)
    return this.shape(rows.map((r) => structuredClone(r)))
  }
}

export function fakeDb(tables: Record<string, Row[]>): FakeDb {
  let seq = 0
  const db: FakeDb = {
    tables,
    rpcCalls: [],
    client: {
      from: (table: string) => new Query(db, table, () => `${table}_${++seq}`),
      rpc: async (fn: string, args: Row) => { db.rpcCalls.push({ fn, args }); return { data: null, error: null } },
    },
  }
  return db
}
