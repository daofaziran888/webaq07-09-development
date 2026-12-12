export type Audience = '考生' | '内部'
export type ProofStatus = '待校' | '准印' | '退回'
export type ProofIssue = '措辞' | '配图'

export interface ProofInput {
  paper: string
  number: string
  body: string
  audience: Audience
  note: string
  question?: string
  issues?: ProofIssue[]
}

export interface Proof extends ProofInput {
  id: string
  status: ProofStatus
  enteredAt: string
  /** 同一题稿的版本号，例如甲、乙、丙。 */
  version: string
  /** 被哪一份改版校样替代；被替代的正文不再进入公开签发件。 */
  supersededBy?: string
  /** 可核对的旧稿依据（原印前留档、退回意见等）。 */
  evidence?: string
  /** 内部复核意见，只留在工作台，不进入考生签发件。 */
  internalReview?: string
}

const KEY = 'exam-proof-desk:print-proof-v1'

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export const SEED_PROOFS: Proof[] = [
  {
    id: 'proof-jia',
    paper: '合成学校-2026-数学',
    number: '第12题',
    question: '合成学校第12题',
    version: '甲',
    body: '<p>合成学校2026年数学第12题：<strong>已知函数</strong> f(x) 在区间上单调递增。</p><p>旧版措辞：求函数的最小值，并说明理由。</p>',
    audience: '考生',
    note: '甲版已准印，后被乙版替代。',
    status: '准印',
    enteredAt: '2026-11-02T09:00:00.000Z',
    supersededBy: 'proof-yi',
    evidence: '原印前校样留档，可与旧工作台题号核对',
  },
  {
    id: 'proof-yi',
    paper: '合成学校-2026-数学',
    number: '第12题',
    question: '合成学校第12题',
    version: '乙',
    body: '<p>合成学校2026年数学第12题：<strong>已知函数</strong> f(x) 在区间上单调递增。</p><p>措辞更正：求函数在给定区间上的最小值，并说明理由。</p><div data-internal="true"><p>旧版正文：求函数的最小值，并说明理由。</p><p>配图位置：函数图象待教研组补齐。</p><p><strong>内部复核意见：</strong>措辞改动需保留首改，配图资料由教研组补齐后再签发。</p></div>',
    audience: '考生',
    note: '复核退回：措辞需更正；配图资料待教研组补齐。',
    status: '退回',
    enteredAt: '2026-11-20T09:00:00.000Z',
    issues: ['措辞', '配图'],
    internalReview: '措辞改动已核对，配图未齐，不得整单送审。',
  },
  {
    id: 'proof-bing',
    paper: '合成学校-2026-数学（备用卷）',
    number: '第12题',
    question: '合成学校第12题',
    version: '丙',
    body: '<p>合成学校2026年数学第12题（备用卷）：<strong>已知函数</strong> f(x) 在区间上单调。</p><p><em>丙版已独立准印，保留正常强调。</em></p>',
    audience: '考生',
    note: '丙版独立准印，与乙版互不占用。',
    status: '准印',
    enteredAt: '2026-11-25T09:00:00.000Z',
    evidence: '丙版独立准印回执',
  },
]

export function listProofs(): Proof[] {
  const store = storage()
  const value = store?.getItem(KEY)
  if (!value) {
    const seeded = clone(SEED_PROOFS)
    store?.setItem(KEY, JSON.stringify(seeded))
    return seeded
  }
  try {
    return (JSON.parse(value) as Proof[]).map((proof) => ({
      ...proof,
      version: proof.version || '初版',
      note: proof.note ?? '',
      body: proof.body ?? '',
      question: proof.question ?? `${proof.paper} ${proof.number}`,
    }))
  } catch {
    const seeded = clone(SEED_PROOFS)
    store?.setItem(KEY, JSON.stringify(seeded))
    return seeded
  }
}

function saveProofs(proofs: Proof[]): void {
  storage()?.setItem(KEY, JSON.stringify(proofs))
}

export function nextVersion(proofs: Proof[], paper: string, number: string): string {
  const versions = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛']
  const count = proofs.filter((proof) => proof.paper === paper && proof.number === number).length
  return versions[Math.min(count, versions.length - 1)]
}

function supersedeOlder(proofs: Proof[], paper: string, number: string, nextId: string): Proof[] {
  // 同一试卷同一题的新改版替代旧稿：旧正文退出公开签发范围，但记录仍留在工作台。
  return proofs.map((entry) =>
    entry.paper === paper && entry.number === number && !entry.supersededBy && entry.status !== '退回' && entry.id !== nextId
      ? { ...entry, supersededBy: nextId }
      : entry,
  )
}

export function registerProof(input: ProofInput): Proof {
  const proofs = listProofs()
  const paper = input.paper.trim()
  const number = input.number.trim()
  if (!paper || !number || !input.body.trim()) {
    throw new Error('请输入试卷号、题号和校样正文')
  }
  const proof: Proof = {
    ...input,
    paper,
    number,
    question: `${paper} ${number}`,
    issues: input.issues?.length ? [...input.issues] : undefined,
    id: `proof-${crypto.randomUUID()}`,
    version: nextVersion(proofs, paper, number),
    status: '待校',
    enteredAt: new Date().toISOString(),
  }
  saveProofs([...supersedeOlder(proofs, paper, number, proof.id), proof])
  return proof
}

export function markProof(id: string, status: Exclude<ProofStatus, '待校'>): void {
  const proofs = listProofs()
  const proof = proofs.find((entry) => entry.id === id)
  if (!proof) throw new Error('找不到该份校样')
  proof.status = status
  saveProofs(proofs)
}

export function updateProof(id: string, patch: Partial<Proof>): Proof {
  const proofs = listProofs()
  const index = proofs.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('找不到该份校样')
  const updated = { ...proofs[index], ...patch, id: proofs[index].id }
  proofs[index] = updated
  saveProofs(proofs)
  return updated
}

/** 被别一份校样替代的旧稿，不进入公开签发件。 */
export function isSuperseded(proof: Proof): boolean {
  if (proof.supersededBy) return true
  return listProofs().some((other) => other.supersededBy === proof.id)
}

/** 恢复示例校样，便于重新走一遍合成学校的核对流程。 */
export function resetProofSeed(): void {
  storage()?.removeItem(KEY)
}
