import { beforeEach, describe, expect, it } from 'vitest'
import type { ReworkOrder } from '@/domain/rework'
import {
  claimLegacy,
  claimRework,
  completeRework,
  createReworkForProof,
  failReworkReview,
  handOverRework,
  legacyCandidates,
  listLegacyNeedFix,
  listReworkOrders,
  resetReworkData,
  verifyRework,
} from '@/domain/rework'
import { listProofs, markProof, resetProofSeed } from '@/proof/records'
import { printableProofs } from '@/proof/printing'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, String(value)),
  }
}

beforeEach(() => {
  const store = memoryStorage()
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true })
  resetProofSeed()
  resetReworkData()
})

function createBoundYi(): ReworkOrder {
  const result = createReworkForProof('proof-yi', { acceptance: '统一验收', reviewer: '复核员·周' })
  expect(result.ok).toBe(true)
  return result.order as ReworkOrder
}

describe('返工单流转', () => {
  it('复核登记需修改会为乙生成一张绑定乙的可领取返工单', () => {
    const order = createBoundYi()
    expect(order.proofId).toBe('proof-yi')
    expect(order.version).toBe('乙')
    expect(order.status).toBe('待领取')
    expect(order.issues).toEqual(['措辞', '配图'])
    expect(order.remainingIssues).toEqual(['措辞', '配图'])
    // 原审校意见不受影响，乙仍是退回状态
    expect(listProofs().find(p => p.id === 'proof-yi')?.status).toBe('退回')
  })

  it('未退回的校样不能生成返工单，准印的丙不产生返工单', () => {
    expect(createReworkForProof('proof-bing', {}).ok).toBe(false)
    expect(listReworkOrders()).toHaveLength(0)
    markProof('proof-yi', '准印')
    expect(createReworkForProof('proof-yi', {}).ok).toBe(false)
  })

  it('分别验收交班后下一班只剩配图，且措辞可先单独验收；图未齐不能结案', () => {
    const order = createBoundYi()
    expect(claimRework(order.id, '校对员·甲').ok).toBe(true)
    const hand = handOverRework(order.id, {
      checker: '校对员·甲',
      acceptance: '分别验收',
      fix: { issue: '措辞', text: '求函数在给定区间上的最小值，并说明理由。', evidence: '原印前留档' },
    })
    expect(hand.ok).toBe(true)
    const handed = hand.order as ReworkOrder
    expect(handed.status).toBe('待领取')
    expect(handed.remainingIssues).toEqual(['配图'])
    expect(handed.scope).toBe('仅配图')
    expect(handed.firstFixes[0].text).toContain('最小值')

    // 下一班领取：工作内容只剩配图
    const claimed = claimRework(order.id, '校对员·乙')
    expect(claimed.order?.remainingIssues).toEqual(['配图'])

    // 复核员可先单独验收措辞
    const partial = verifyRework(order.id, { reviewer: '复核员·周', issues: ['措辞'] })
    expect(partial.ok).toBe(true)
    expect(partial.order?.verifiedIssues).toEqual(['措辞'])
    expect(partial.order?.status).not.toBe('已结案')
    // 图未齐不能结案
    expect(verifyRework(order.id, { reviewer: '复核员·周' }).ok).toBe(false)
  })

  it('整单统一验收：图齐后带首改整单送审，复核员同时验收两项并只结案一次', () => {
    const order = createBoundYi()
    claimRework(order.id, '校对员·甲')
    const hand = handOverRework(order.id, {
      checker: '校对员·甲',
      acceptance: '统一验收',
      fix: { issue: '措辞', text: '首改后的措辞', evidence: '首改材料' },
    })
    expect(hand.order?.scope).toBe('整单（含首改）')
    expect(hand.order?.status).toBe('待领取')

    // 第二班从乙的返工单实际领取整单
    const second = claimRework(order.id, '校对员·乙')
    expect(second.order?.remainingIssues).toEqual(['配图'])
    const done = completeRework(order.id, {
      checker: '校对员·乙',
      issue: '配图',
      text: '配图已补齐',
      evidence: '教研组资料',
      imageReady: true,
    })
    expect(done.order?.status).toBe('待复核')
    expect(done.order?.firstFixes.map(f => f.issue)).toContain('措辞')

    const verified = verifyRework(order.id, { reviewer: '复核员·周' })
    expect(verified.ok).toBe(true)
    expect(verified.order?.status).toBe('已结案')
    expect(verified.order?.closeCount).toBe(1)
    expect(listProofs().find(p => p.id === 'proof-yi')?.status).toBe('准印')
    // 乙只结案一次
    expect(verifyRework(order.id, { reviewer: '复核员·周' }).ok).toBe(false)
    expect(listReworkOrders().filter(o => o.proofId === 'proof-yi')).toHaveLength(1)
  })

  it('只交回措辞不能整单送审，下一班仍能领到缺图工作', () => {
    const order = createBoundYi()
    claimRework(order.id, '校对员·甲')
    handOverRework(order.id, {
      checker: '校对员·甲',
      acceptance: '统一验收',
      fix: { issue: '措辞', text: '首改', evidence: '材料' },
    })
    expect(listReworkOrders()[0].status).toBe('待领取')
    expect(listReworkOrders()[0].remainingIssues).toEqual(['配图'])
    expect(listReworkOrders()[0].remainingIssues.length).toBeGreaterThan(0)
  })

  it('复核失败后接班人从原返工单重新打开稿件办理', () => {
    const order = createBoundYi()
    claimRework(order.id, '校对员·甲')
    handOverRework(order.id, { checker: '校对员·甲', acceptance: '统一验收', fix: { issue: '措辞', text: '首改', evidence: '材料' } })
    claimRework(order.id, '校对员·乙')
    completeRework(order.id, { checker: '校对员·乙', issue: '配图', text: '图齐', evidence: '教研组' })
    expect(failReworkReview(order.id, { reviewer: '复核员·周', reason: '图不清晰' }).ok).toBe(true)
    expect(listReworkOrders()[0].status).toBe('复核未通过')
    const reopened = claimRework(order.id, '校对员·丙')
    expect(reopened.ok).toBe(true)
    expect(reopened.order?.status).toBe('办理中')
    expect(reopened.order?.events.some(e => e.action.includes('重新打开稿件'))).toBe(true)
    expect(reopened.order?.approvedVersion).toBe('乙')
  })
})

describe('公开签发件', () => {
  it('乙退回时甲已被替代、丙独立准印，数学卷暂无可签发正文', () => {
    const print = printableProofs(listProofs(), '合成学校-2026-数学')
    expect(print).toEqual([])
    expect(printableProofs(listProofs(), '合成学校-2026-数学（备用卷）').map(p => p.version)).toEqual(['丙'])
  })

  it('乙结案后只有乙进入考生件，甲被替代仍不签发', () => {
    const order = createBoundYi()
    claimRework(order.id, '校对员·甲')
    handOverRework(order.id, { checker: '校对员·甲', acceptance: '统一验收', fix: { issue: '措辞', text: '首改', evidence: '材料' } })
    claimRework(order.id, '校对员·乙')
    completeRework(order.id, { checker: '校对员·乙', issue: '配图', text: '图齐', evidence: '教研组' })
    verifyRework(order.id, { reviewer: '复核员·周' })
    const print = printableProofs(listProofs(), '合成学校-2026-数学')
    expect(print.map(p => p.version)).toEqual(['乙'])
  })
})

describe('旧工作台需修改记录', () => {
  it('只登记题号，补认到乙的旧稿会生成返工单但不占用乙的返工单', () => {
    const yiOrder = createBoundYi()
    const legacy = listLegacyNeedFix()[0]
    const candidates = legacyCandidates(legacy)
    expect(candidates.find(c => c.proof.id === 'proof-yi')?.eligible).toBe(false)
    expect(candidates.find(c => c.proof.id === 'proof-bing')?.eligible).toBe(false)
    // 不能补认丙（独立准印）
    expect(claimLegacy(legacy.id, 'proof-bing', '校对员·甲').ok).toBe(false)
    // 也不能再占乙
    expect(claimLegacy(legacy.id, 'proof-yi', '校对员·甲').ok).toBe(false)
    expect(listLegacyNeedFix()[0].状态).toBe('待认领')
    expect(listReworkOrders().find(o => o.id === yiOrder.id)?.status).toBe('待领取')
  })

  it('补认有依据且未被占用的旧稿后可办理', () => {
    // 先把乙结案并释放占用：走一遍完整流程
    const order = createBoundYi()
    claimRework(order.id, '校对员·甲')
    handOverRework(order.id, { checker: '校对员·甲', acceptance: '统一验收', fix: { issue: '措辞', text: '首改', evidence: '材料' } })
    claimRework(order.id, '校对员·乙')
    completeRework(order.id, { checker: '校对员·乙', issue: '配图', text: '图齐', evidence: '教研组' })
    verifyRework(order.id, { reviewer: '复核员·周' })

    const legacy = listLegacyNeedFix()[0]
    // 甲被乙替代、有依据：允许补认
    const candidates = legacyCandidates(legacy)
    expect(candidates.find(c => c.proof.id === 'proof-jia')?.eligible).toBe(true)
    const claimed = claimLegacy(legacy.id, 'proof-jia', '校对员·甲')
    expect(claimed.ok).toBe(true)
    expect(claimed.order?.proofId).toBe('proof-jia')
    expect(claimed.order?.legacyId).toBe(legacy.id)
    expect(listLegacyNeedFix()[0].状态).toBe('已认领')
  })

  it('补认的旧稿没有依据或独立准印时拒绝', () => {
    const order = createBoundYi()
    expect(order.proofId).toBe('proof-yi')
    const legacy = listLegacyNeedFix()[0]
    const candidates = legacyCandidates(legacy)
    expect(candidates.find(c => c.proof.id === 'proof-bing')?.reason).toContain('准印')
  })
})
