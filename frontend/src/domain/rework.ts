import type { ProofIssue } from '@/proof/records'
import { listProofs, updateProof } from '@/proof/records'
import type { Proof } from '@/proof/records'

export type Acceptance = '分别验收' | '统一验收'
export type ReworkScope = '仅配图' | '整单（含首改）'
export type ReworkStatus = '待领取' | '办理中' | '待复核' | '复核未通过' | '已结案'

export type FirstFix = {
  /** 首改保留在原单上，后续班次只读回看，不能覆盖第一人的改动。 */
  issue: ProofIssue
  text: string
  evidence: string
  by: string
  at: string
}

export type ReworkEvent = {
  at: string
  actor: string
  action: string
  detail: string
}

export type ReworkOrder = {
  id: string
  proofId: string
  paper: string
  number: string
  question: string
  version: string
  issues: ProofIssue[]
  /** 还没办完、仍需下一班领取的工作。 */
  remainingIssues: ProofIssue[]
  fixedIssues: ProofIssue[]
  verifiedIssues: ProofIssue[]
  firstFixes: FirstFix[]
  scope: ReworkScope
  acceptance: Acceptance
  status: ReworkStatus
  assignee: string
  reviewer: string
  createdAt: string
  claimedAt?: string
  handedOverAt?: string
  submittedAt?: string
  closedAt?: string
  closeCount: number
  /** 定稿前始终以这笔返工核准的校样版本为准。 */
  approvedVersion: string
  legacyId?: string
  events: ReworkEvent[]
}

export type LegacyStatus = '待认领' | '已认领' | '已办理'
export type LegacyNeedFix = {
  id: string
  题号: string
  记录: string
  状态: LegacyStatus
  proofId?: string
  reworkId?: string
  note: string
}

type ReworkResult<T = ReworkOrder> = { ok: boolean; message: string; order?: T }

const REWORK_KEY = 'exam-proof-desk:rework-v1'
const LEGACY_KEY = 'exam-proof-desk:legacy-v1'

export const SEED_LEGACY: LegacyNeedFix[] = [
  {
    id: 'legacy-12',
    题号: '第12题',
    记录: '需修改',
    状态: '待认领',
    note: '旧工作台只登记题号，需补认到有依据的旧稿后才能办理',
  },
]

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function now(): string {
  return new Date().toISOString()
}

export function listReworkOrders(): ReworkOrder[] {
  const raw = storage()?.getItem(REWORK_KEY)
  if (!raw) return []
  try {
    return (JSON.parse(raw) as ReworkOrder[]).map((order) => ({
      ...order,
      verifiedIssues: order.verifiedIssues ?? [],
      firstFixes: order.firstFixes ?? [],
      events: order.events ?? [],
      closeCount: order.closeCount ?? 0,
    }))
  } catch {
    return []
  }
}

function saveOrders(orders: ReworkOrder[]): void {
  storage()?.setItem(REWORK_KEY, JSON.stringify(orders))
}

export function listLegacyNeedFix(): LegacyNeedFix[] {
  const raw = storage()?.getItem(LEGACY_KEY)
  if (raw) {
    try {
      return JSON.parse(raw) as LegacyNeedFix[]
    } catch {
      // 损坏时回到示例旧单
    }
  }
  storage()?.setItem(LEGACY_KEY, JSON.stringify(SEED_LEGACY))
  return clone(SEED_LEGACY)
}

function saveLegacy(rows: LegacyNeedFix[]): void {
  storage()?.setItem(LEGACY_KEY, JSON.stringify(rows))
}

export function resetReworkData(): void {
  storage()?.removeItem(REWORK_KEY)
  storage()?.removeItem(LEGACY_KEY)
}

export function resetLegacyNeedFix(): void {
  storage()?.removeItem(LEGACY_KEY)
}

export function findReworkOrder(id: string): ReworkOrder | undefined {
  return listReworkOrders().find((order) => order.id === id)
}

/** 同一份原校样同时只能有一张未结案的返工单。 */
export function openReworkForProof(proofId: string): ReworkOrder | undefined {
  return listReworkOrders().find(
    (order) => order.proofId === proofId && order.status !== '已结案',
  )
}

function withOrder(
  id: string,
  update: (order: ReworkOrder) => ReworkOrder,
): ReworkResult {
  const orders = listReworkOrders()
  const index = orders.findIndex((order) => order.id === id)
  if (index < 0) return { ok: false, message: '找不到这张返工单' }
  const updated = update(clone(orders[index]))
  orders[index] = updated
  saveOrders(orders)
  return { ok: true, message: '已更新返工单', order: updated }
}

function event(actor: string, action: string, detail: string): ReworkEvent {
  return { at: now(), actor, action, detail }
}

export function defaultIssuesForProof(proof: Proof): ProofIssue[] {
  if (proof.issues?.length) return [...proof.issues]
  const note = String(proof.note ?? '')
  if (proof.internalReview || note.includes('配图')) return ['措辞', '配图']
  return ['措辞']
}

/**
 * 复核登记「需修改」后，必须生成一张绑定该份被退回校样的可领取返工单。
 * 原审校意见不在这里改动，仍保持已核准。
 */
export function createReworkForProof(
  proofId: string,
  options: { acceptance?: Acceptance; reviewer?: string; reviewId?: number } = {},
): ReworkResult {
  const proof = listProofs().find((entry) => entry.id === proofId)
  if (!proof) return { ok: false, message: '找不到被退回的校样' }
  if (proof.status !== '退回') {
    return { ok: false, message: '只有已退回的校样才能生成返工单' }
  }
  if (openReworkForProof(proofId)) {
    return { ok: false, message: '该份校样已有未结案的返工单，不能重复生成' }
  }
  const closed = listReworkOrders().find(
    (order) => order.proofId === proofId && order.status === '已结案',
  )
  if (closed) {
    return { ok: false, message: '该份校样已结案，不能再次生成返工单' }
  }
  const issues = defaultIssuesForProof(proof)
  const acceptance = options.acceptance ?? '统一验收'
  const order: ReworkOrder = {
    id: `rework-${proofId}-${Date.now()}`,
    proofId,
    paper: proof.paper,
    number: proof.number,
    question: proof.question ?? '',
    version: proof.version,
    issues,
    remainingIssues: [...issues],
    fixedIssues: [],
    verifiedIssues: [],
    firstFixes: [],
    scope: '整单（含首改）',
    acceptance,
    status: '待领取',
    assignee: '',
    reviewer: options.reviewer ?? '',
    createdAt: now(),
    closeCount: 0,
    approvedVersion: proof.version,
    events: [
      event(
        options.reviewer || '复核员',
        '复核退回生成返工单',
        `绑定${proof.version}版校样；待办：${issues.join('、')}`,
      ),
    ],
  }
  saveOrders([...listReworkOrders(), order])
  return { ok: true, message: `已生成绑定「${proof.version}」的返工单`, order }
}

function canClaim(order: ReworkOrder): boolean {
  return order.status === '待领取' || order.status === '复核未通过'
}

/** 校对员从原返工单领取工作；复核失败后也从同一张单重新打开稿件。 */
export function claimRework(id: string, checker: string): ReworkResult {
  const name = checker.trim()
  if (!name) return { ok: false, message: '请填写领取的校对员' }
  try {
    return withOrder(id, (order) => {
      if (!canClaim(order)) {
        throw new Error(
          order.status === '已结案' ? '该返工单已结案，不能重复领取' : '该返工单当前不能被领取',
        )
      }
      const reopening = order.status === '复核未通过'
      order.status = '办理中'
      order.assignee = name
      order.claimedAt = now()
      order.events.push(
        event(
          name,
          reopening ? '从原返工单重新打开稿件' : '领取返工工作',
          reopening
            ? `从原单重新办理，定稿仍以${order.approvedVersion}版为准`
            : `可办工作：${order.remainingIssues.length ? order.remainingIssues.join('、') : '按项复核验收'}`,
        ),
      )
      return order
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

function addFix(order: ReworkOrder, fix: FirstFix): void {
  order.fixedIssues = Array.from(new Set([...order.fixedIssues, fix.issue]))
  const existing = order.firstFixes.find((entry) => entry.issue === fix.issue)
  if (existing) {
    // 只有最初那一次改动算首改，之后只做回看，不覆盖第一人的措辞。
    if (existing.text !== fix.text || existing.evidence !== fix.evidence) {
      order.events.push(event(fix.by, '补记核对材料', `首改（${fix.issue}）仍保留第一人的版本`))
    }
  } else {
    order.firstFixes.push(fix)
  }
  order.remainingIssues = order.issues.filter((issue) => !order.fixedIssues.includes(issue))
}

/**
 * 办理并交班。首改留在原单；未齐的工作继续可领取。
 * - 分别验收：下一班只剩配图，复核员可以单独先验收措辞；
 * - 统一验收：下一班领整单（带首改），图齐后一起送审。
 */
export function handOverRework(
  id: string,
  input: {
    checker: string
    acceptance: Acceptance
    fix: { issue: ProofIssue; text: string; evidence: string }
  },
): ReworkResult {
  const checker = input.checker.trim()
  if (!checker) return { ok: false, message: '请填写办理的校对员' }
  if (!input.fix.text.trim()) return { ok: false, message: '请填写首改后的文字，留作核对材料' }
  try {
    return withOrder(id, (order) => {
      if (order.status !== '办理中') throw new Error('只有办理中的返工单才能交班')
      if (order.assignee && order.assignee !== checker) {
        throw new Error(`该单由 ${order.assignee} 办理中，不能由 ${checker} 交班`)
      }
      order.acceptance = input.acceptance
      addFix(order, {
        issue: input.fix.issue,
        text: input.fix.text.trim(),
        evidence: input.fix.evidence.trim() || '首改核对材料',
        by: checker,
        at: now(),
      })
      order.handedOverAt = now()
      if (order.remainingIssues.length === 0) {
        order.status = '待复核'
        order.submittedAt = now()
        order.events.push(event(checker, '全量交回复核', `已办：${order.issues.join('、')}`))
        return order
      }
      // 图未齐时不能整单送审，必须留给下一班可领取的工作。
      order.scope = input.acceptance === '分别验收'
        ? (order.remainingIssues.length === 1 && order.remainingIssues[0] === '配图' ? '仅配图' : '整单（含首改）')
        : '整单（含首改）'
      order.status = '待领取'
      order.assignee = ''
      const nextWork = input.acceptance === '分别验收'
        ? '下一班仅补配图，措辞可单独验收'
        : '下一班领整单，回看首改，图齐后一起送审'
      order.events.push(
        event(checker, '交班', `首改已留存；剩余：${order.remainingIssues.join('、')}；${nextWork}`),
      )
      return order
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** 下一班继续办理剩余工作，图齐后统一送复核。 */
export function completeRework(
  id: string,
  input: {
    checker: string
    issue: ProofIssue
    text: string
    evidence: string
    imageReady?: boolean
  },
): ReworkResult {
  const checker = input.checker.trim()
  if (!checker) return { ok: false, message: '请填写办理的校对员' }
  if (!input.text.trim()) return { ok: false, message: '请填写本次办理的核对材料' }
  try {
    return withOrder(id, (order) => {
      if (order.status !== '办理中') throw new Error('请先领取这张返工单')
      if (order.assignee && order.assignee !== checker) {
        throw new Error(`该单由 ${order.assignee} 办理中`)
      }
      if (!order.remainingIssues.includes(input.issue)) {
        throw new Error(`本单剩余工作不含「${input.issue}」`)
      }
      if (input.issue === '配图' && input.imageReady === false) {
        throw new Error('配图资料尚未补齐，不能送审')
      }
      if (!order.fixedIssues.includes(input.issue)) {
        addFix(order, {
          issue: input.issue,
          text: input.text.trim(),
          evidence: input.evidence.trim() || '办理材料',
          by: checker,
          at: now(),
        })
      }
      if (order.remainingIssues.length > 0) {
        // 还有缺图等工作，不能只把首改交出去而让下一班无工作可领。
        order.status = '待领取'
        order.assignee = ''
        order.scope = '整单（含首改）'
        order.events.push(
          event(checker, '交回未齐工作', `首改已留存；仍有待办：${order.remainingIssues.join('、')}，下一班可领取`),
        )
        return order
      }
      order.status = '待复核'
      order.submittedAt = now()
      order.events.push(
        event(
          checker,
          order.acceptance === '统一验收' ? '带首改整单送审' : '送复核',
          `送审内容：${order.issues.join('、')}`,
        ),
      )
      return order
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * 复核员从返工单接回。可以按项验收；全部项通过后结案，且乙只结案一次。
 * 结案后把该版本置为准印，但不会撤销其他试卷的独立准印。
 */
export function verifyRework(
  id: string,
  input: { reviewer: string; issues?: ProofIssue[] },
): ReworkResult {
  const reviewer = input.reviewer.trim()
  if (!reviewer) return { ok: false, message: '请填写复核员' }
  try {
    const result = withOrder(id, (order) => {
      if (order.status === '已结案') throw new Error('该返工单已结案，不能重复结案')
      if (order.status !== '待复核' && order.status !== '办理中' && order.status !== '待领取') {
        throw new Error('当前状态不能验收')
      }
      // 不指定验收项时，默认验收「已交回但尚未验收」的部分：
      // 分别验收可以先验措辞；统一验收则要等两项都交回后才能一次验收。
      const targets = input.issues?.length
        ? input.issues
        : order.issues.filter(
            (issue) => order.fixedIssues.includes(issue) && !order.verifiedIssues.includes(issue),
          )
      if (!targets.length) {
        throw new Error('没有可验收的项目，请先办理并交回')
      }
      if (!targets.every((issue) => order.fixedIssues.includes(issue))) {
        throw new Error('尚有未交回的项目，不能验收')
      }
      if (order.acceptance === '统一验收' && targets.length < order.issues.length) {
        throw new Error('该单约定统一验收，须整单同时验收两项')
      }
      order.verifiedIssues = Array.from(new Set([...order.verifiedIssues, ...targets]))
      order.reviewer = reviewer
      const missing = order.issues.filter((issue) => !order.verifiedIssues.includes(issue))
      if (missing.length > 0) {
        // 分别验收：措辞可先单独验收，缺图工作仍留给下一班。
        order.events.push(
          event(reviewer, '按项验收', `已验：${targets.join('、')}；待验：${missing.join('、')}`),
        )
        return order
      }
      if (order.remainingIssues.length > 0) {
        throw new Error(`仍有未完成工作：${order.remainingIssues.join('、')}，不能结案`)
      }
      if (order.closeCount >= 1) throw new Error('该返工单已结案一次，不能重复结案')
      order.status = '已结案'
      order.closedAt = now()
      order.closeCount += 1
      order.events.push(
        event(reviewer, '验收并结案', `定稿以${order.approvedVersion}版为准；结案一次`),
      )
      return order
    })
    if (!result.ok || !result.order) return result
    if (result.order.status === '已结案') {
      const proof = listProofs().find((entry) => entry.id === result.order!.proofId)
      if (proof && !proof.supersededBy) {
        updateProof(proof.id, { status: '准印' })
      }
    }
    return result
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** 复核失败：退回同一张返工单，接班人从原单重新打开稿件办理。 */
export function failReworkReview(id: string, input: { reviewer: string; reason: string }): ReworkResult {
  const reviewer = input.reviewer.trim()
  if (!reviewer) return { ok: false, message: '请填写复核员' }
  try {
    return withOrder(id, (order) => {
      const reopenTarget = order.status === '复核未通过'
      if (order.status === '已结案') throw new Error('该返工单已结案，不能退回')
      if (!reopenTarget && order.status !== '待复核') {
        throw new Error('只有待复核的返工单才能登记复核失败')
      }
      order.status = '复核未通过'
      order.reviewer = reviewer
      order.assignee = ''
      // 已验项保留首改材料，但需要重新办理后再验收。
      order.verifiedIssues = []
      if (!reopenTarget) {
        order.remainingIssues = [...order.issues]
        order.fixedIssues = []
      }
      order.scope = '整单（含首改）'
      order.events.push(
        event(reviewer, '复核未通过', `${input.reason || '需重新办理'}；接班人从原返工单重新打开稿件，定稿仍以${order.approvedVersion}版为准`),
      )
      return order
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

// ------------------------------------------------------------
// 旧工作台「需修改」记录：只记题号，必须补认到有依据的旧稿。
// ------------------------------------------------------------

export type LegacyCandidate = {
  proof: Proof
  eligible: boolean
  reason: string
}

export function legacyCandidates(legacy: LegacyNeedFix): LegacyCandidate[] {
  return listProofs()
    .filter(
      (proof) =>
        proof.question === legacy.题号 ||
        proof.number === legacy.题号 ||
        String(proof.question ?? '').includes(legacy.题号),
    )
    .map((proof) => {
      if (openReworkForProof(proof.id)) {
        return { proof, eligible: false, reason: '该稿已绑定未结案的返工，旧单不能占用' }
      }
      if (proof.status === '准印' && !proof.supersededBy) {
        return { proof, eligible: false, reason: '该稿独立准印在案，旧单不能撤掉准印' }
      }
      if (!proof.supersededBy) {
        return { proof, eligible: false, reason: '该稿是当前工作稿，旧单应补认到被替代的旧稿' }
      }
      if (!proof.evidence?.trim()) {
        return { proof, eligible: false, reason: '该旧稿没有可核对依据' }
      }
      return { proof, eligible: true, reason: '可补认办理' }
    })
}

/**
 * 打开旧单并补认到有依据的旧稿后办理：
 * 不占用乙的返工单，也不改动丙的准印状态。
 */
export function claimLegacy(id: string, proofId: string, actor: string): ReworkResult {
  const name = actor.trim()
  if (!name) return { ok: false, message: '请填写经办人' }
  const legacyRows = listLegacyNeedFix()
  const legacy = legacyRows.find((row) => row.id === id)
  if (!legacy) return { ok: false, message: '找不到这张旧需修改记录' }
  if (legacy.状态 !== '待认领') return { ok: false, message: '该旧单已认领，不能重复补认' }
  const proof = listProofs().find((entry) => entry.id === proofId)
  if (!proof) return { ok: false, message: '找不到要补认的旧稿' }
  if (proof.question !== legacy.题号 && proof.number !== legacy.题号) {
    return { ok: false, message: '补认的旧稿与旧单题号不一致' }
  }
  const candidate = legacyCandidates(legacy).find((item) => item.proof.id === proofId)
  if (!candidate?.eligible) {
    return { ok: false, message: candidate?.reason ?? '该旧稿不能补认' }
  }
  if (legacy.reworkId && findReworkOrder(legacy.reworkId)) {
    return { ok: false, message: '该旧单已生成返工单，不能重复补认' }
  }
  const order: ReworkOrder = {
    id: `rework-legacy-${id}-${Date.now()}`,
    proofId,
    paper: proof.paper,
    number: proof.number,
    question: proof.question ?? legacy.题号,
    version: proof.version,
    issues: ['措辞'],
    remainingIssues: ['措辞'],
    fixedIssues: [],
    verifiedIssues: [],
    firstFixes: [],
    scope: '整单（含首改）',
    acceptance: '统一验收',
    status: '待领取',
    assignee: '',
    reviewer: '',
    createdAt: now(),
    closeCount: 0,
    approvedVersion: proof.version,
    legacyId: id,
    events: [event(name, '补认旧稿', `旧单${legacy.题号}补认到${proof.version}版旧稿`)],
  }
  saveOrders([...listReworkOrders(), order])
  const updatedLegacy = legacyRows.map((row) =>
    row.id === id ? { ...row, 状态: '已认领' as LegacyStatus, proofId, reworkId: order.id } : row,
  )
  saveLegacy(updatedLegacy)
  return { ok: true, message: `已补认到${proof.version}版旧稿并生成返工单`, order }
}

export function markLegacyHandled(reworkId: string): void {
  const order = findReworkOrder(reworkId)
  if (!order?.legacyId) return
  const rows = listLegacyNeedFix().map((row) =>
    row.reworkId === reworkId ? { ...row, 状态: '已办理' as LegacyStatus } : row,
  )
  saveLegacy(rows)
}

/** 供页面显示：该题原审校意见仍可查，不因复核退回或返工结案被改写。 */
export function originalCorrectionState(questionNumber: string, corrections: { 题目编号: string; status: string }[]): string {
  const matched = corrections.filter((row) => row.题目编号 === questionNumber)
  if (!matched.length) return '无原审校意见'
  return matched.map((row) => row.status).join('、')
}

/**
 * 复核登记「需修改」时调用：找到该题已被退回的校样，生成绑定它的返工单。
 * 同题的准印稿（如丙）不参与；原审校意见也不在这里改动，保持已核准。
 */
export function bindReworkForReview(
  questionNumber: string,
  reviewer: string,
): ReworkResult {
  const proofs = listProofs()
  const returned = proofs
    .filter(
      (proof) =>
        (proof.question === questionNumber || proof.number === questionNumber) &&
        proof.status === '退回' &&
        !proof.supersededBy,
    )
    .sort((a, b) => b.enteredAt.localeCompare(a.enteredAt))
  if (!returned.length) {
    return { ok: false, message: '该题没有可绑定的退回校样，返工单未生成' }
  }
  const target = returned[0]
  const existing = openReworkForProof(target.id)
  if (existing) {
    return { ok: true, message: `该题已有未结案返工单（${target.version}版）`, order: existing }
  }
  return createReworkForProof(target.id, { reviewer, acceptance: '统一验收' })
}
