<template>
  <section class="page" data-testid="rework-page">
    <header class="page-head">
      <div>
        <h2>返工单</h2>
        <p class="page-desc">复核退回后绑定原校样生成可领取返工单；交班后复核员从原单接回，定稿以这笔返工核准的版本为准。</p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" data-testid="reset-rework" @click="resetAll">恢复示例返工数据</button>
      </div>
    </header>

    <p v-if="message" role="status" data-testid="rework-message">{{ message }}</p>

    <div class="stat-row">
      <article class="stat-card"><span class="stat-label">可领取</span><strong class="stat-value" data-testid="count-claimable">{{ counts['待领取'] + counts['复核未通过'] }}</strong></article>
      <article class="stat-card"><span class="stat-label">办理中</span><strong class="stat-value">{{ counts['办理中'] }}</strong></article>
      <article class="stat-card"><span class="stat-label">待复核</span><strong class="stat-value">{{ counts['待复核'] }}</strong></article>
      <article class="stat-card"><span class="stat-label">已结案</span><strong class="stat-value" data-testid="count-closed">{{ counts['已结案'] }}</strong></article>
    </div>

    <h3>原校样（合成学校甲 / 乙 / 丙）</h3>
    <div class="table-scroll"><table class="data-table" data-testid="proof-table">
      <thead><tr><th>版本</th><th>试卷号</th><th>题号</th><th>状态</th><th>被替代</th><th>可公开签发</th><th>返工单</th><th>办理</th></tr></thead>
      <tbody>
        <tr v-for="proof in proofs" :key="proof.id" :data-testid="`rp-${proof.id}`">
          <td>{{ proof.version }}</td>
          <td>{{ proof.paper }}</td>
          <td>{{ proof.number }}</td>
          <td>{{ proof.status }}</td>
          <td>{{ proof.supersededBy ? '是' : '否' }}</td>
          <td>{{ issued(proof.id) ? '是' : '否' }}</td>
          <td>{{ orderFor(proof.id)?.status ?? '—' }}</td>
          <td class="row-actions">
            <button
              v-if="proof.status === '退回' && !orderFor(proof.id)"
              class="link"
              type="button"
              :data-testid="`create-${proof.id}`"
              @click="create(proof.id)"
            >复核登记需修改</button>
            <button
              v-if="proof.status === '准印' && issued(proof.id)"
              class="link"
              type="button"
              :data-testid="`issue-${proof.id}`"
              @click="issueProof(proof)"
            >签发考生件</button>
            <button
              v-if="orderFor(proof.id)"
              class="link"
              type="button"
              :data-testid="`jump-${proof.id}`"
              @click="selectedOrder = orderFor(proof.id)!.id"
            >打开返工单</button>
          </td>
        </tr>
      </tbody>
    </table></div>

    <h3>旧工作台「需修改」记录（只记题号）</h3>
    <div class="table-scroll"><table class="data-table" data-testid="legacy-table">
      <thead><tr><th>单号</th><th>题号</th><th>记录</th><th>状态</th><th>补认到有依据的旧稿</th><th>办理</th></tr></thead>
      <tbody>
        <tr v-for="row in legacy" :key="row.id" :data-testid="`legacy-${row.id}`">
          <td>{{ row.id }}</td>
          <td>{{ row.题号 }}</td>
          <td>{{ row.记录 }}</td>
          <td>{{ row.状态 }}</td>
          <td>
            <select v-model="legacyProof[row.id]" :data-testid="`legacy-pick-${row.id}`">
              <option value="">选择旧稿</option>
              <option
                v-for="candidate in candidates(row)"
                :key="candidate.proof.id"
                :value="candidate.proof.id"
                :disabled="!candidate.eligible"
              >{{ candidate.proof.version }}版 · {{ candidate.reason }}</option>
            </select>
          </td>
          <td>
            <button
              v-if="row.状态 === '待认领'"
              class="link"
              type="button"
              :data-testid="`legacy-claim-${row.id}`"
              @click="claimLegacyRow(row)"
            >补认并办理</button>
            <span v-else>{{ row.proofId ? '已补认' : '' }}</span>
          </td>
        </tr>
      </tbody>
    </table></div>
    <p class="page-desc">旧单只补认可核对的旧稿；不占用乙的返工单，也不改动丙的准印。</p>

    <h3>返工单</h3>
    <div class="table-scroll"><table class="data-table" data-testid="rework-table">
      <thead><tr><th>单号</th><th>版本</th><th>两项工作</th><th>剩余</th><th>已办</th><th>已验</th><th>验收方式</th><th>状态</th><th>经办</th><th>结案</th><th>办理</th></tr></thead>
      <tbody>
        <tr v-for="order in orders" :key="order.id" :data-testid="`order-${order.id}`" :data-status="order.status">
          <td>{{ order.id }}</td>
          <td>{{ order.version }}</td>
          <td>{{ order.issues.join('、') }}</td>
          <td>{{ order.remainingIssues.join('、') || '—' }}</td>
          <td>{{ order.fixedIssues.join('、') || '—' }}</td>
          <td>{{ order.verifiedIssues.join('、') || '—' }}</td>
          <td>{{ order.acceptance }}</td>
          <td>{{ order.status }}</td>
          <td>{{ order.assignee || '—' }}</td>
          <td>{{ order.closeCount }}</td>
          <td class="row-actions">
            <button class="link" type="button" :data-testid="`open-${order.id}`" @click="selectedOrder = order.id">查看</button>
            <button v-if="order.legacyId" class="link" type="button" :data-testid="`legacy-done-${order.id}`" @click="legacyDone(order.id)">旧单标记已办理</button>
          </td>
        </tr>
        <tr v-if="!orders.length"><td colspan="11">暂无返工单</td></tr>
      </tbody>
    </table></div>

    <section class="panel" v-if="order">
      <header class="panel-header">
        <h3>返工单详情 {{ order.id }}</h3>
        <span>绑定 {{ order.version }} 版校样；定稿依据：{{ order.proofId }}</span>
      </header>
      <div class="panel-body">
        <div class="panel-row">
          <div class="panel-col">
            <h4>首改留存（只读）</h4>
            <ul class="link-list" data-testid="first-fixes">
              <li v-for="(fix, i) in order.firstFixes" :key="i">
                <span class="link-badge source">{{ fix.issue }}</span>
                <span class="link-text">{{ fix.text }}</span>
                <p class="link-constraint">依据：{{ fix.evidence }}；{{ fix.by }} {{ fix.at }}</p>
              </li>
              <li v-if="!order.firstFixes.length">尚无首改</li>
            </ul>
          </div>
          <div class="panel-col">
            <h4>流转记录</h4>
            <ul class="link-list" data-testid="events">
              <li v-for="(entry, i) in order.events" :key="i">
                <span class="link-text">{{ entry.action }}</span>
                <p class="link-constraint">{{ entry.actor }}：{{ entry.detail }} · {{ entry.at }}</p>
              </li>
            </ul>
          </div>
        </div>

        <div class="ops">
          <label class="filter-item">经办人<input v-model="actor" data-testid="actor"></label>
          <button class="btn" type="button" data-testid="claim" @click="claim">领取 / 打开稿件</button>

          <template v-if="order.status === '办理中'">
            <label class="filter-item">本次办理
              <select :key="`${order.id}-${order.remainingIssues.join()}`" v-model="fixIssue" data-testid="fix-issue">
                <option v-for="issue in order.remainingIssues" :key="issue">{{ issue }}</option>
              </select>
            </label>
            <label class="filter-item">核对材料<input v-model="fixText" data-testid="fix-text"></label>
            <label class="filter-item">依据<input v-model="fixEvidence" data-testid="fix-evidence"></label>
            <label class="filter-item">验收方式
              <select v-model="acceptance" data-testid="acceptance">
                <option>分别验收</option><option>统一验收</option>
              </select>
            </label>
            <label class="filter-item" v-if="(fixIssue === '配图')">资料齐全
              <select v-model="imageReady" data-testid="image-ready"><option :value="true">是</option><option :value="false">否</option></select>
            </label>
            <button class="btn primary" type="button" data-testid="handover" @click="handover">交班</button>
            <button class="btn" type="button" data-testid="complete" @click="complete">继续办理</button>
          </template>
        </div>

        <div class="ops">
          <label class="filter-item">复核员<input v-model="reviewer" data-testid="reviewer"></label>
          <label class="filter-item">验收项
            <span class="check-group" data-testid="verify-issues">
              <label v-for="issue in order.issues" :key="issue">
                <input type="checkbox" :value="issue" v-model="verifyIssues"> {{ issue }}
              </label>
            </span>
          </label>
          <button class="btn" type="button" data-testid="verify" @click="verify">从返工单接回验收</button>
          <label class="filter-item">复核失败原因<input v-model="reason" data-testid="fail-reason"></label>
          <button class="btn" type="button" data-testid="fail" @click="fail">登记复核失败</button>
        </div>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { listProofs, resetProofSeed } from '@/proof/records'
import type { Proof } from '@/proof/records'
import {
  claimLegacy,
  claimRework,
  completeRework,
  createReworkForProof,
  failReworkReview,
  findReworkOrder,
  handOverRework,
  listLegacyNeedFix,
  legacyCandidates,
  listReworkOrders,
  markLegacyHandled,
  resetReworkData,
  verifyRework,
} from '@/domain/rework'
import { downloadPrintDocument, printableProofs } from '@/proof/printing'
import type { Acceptance } from '@/domain/rework'
import type { ProofIssue as Issue } from '@/proof/records'

const proofs = ref(listProofs())
const orders = ref(listReworkOrders())
const message = ref('')
const actor = ref('校对员·甲')
const reviewer = ref('复核员·周')
const fixIssue = ref<Issue>('措辞')
const fixText = ref('')
const fixEvidence = ref('')
const acceptance = ref<Acceptance>('统一验收')
const imageReady = ref(true)
const verifyIssues = ref<Issue[]>([])
const reason = ref('')
const selectedOrder = ref('')

const order = computed(() => orders.value.find((entry) => entry.id === selectedOrder.value))
const counts = computed(() => {
  const base: Record<string, number> = { 待领取: 0, 办理中: 0, 待复核: 0, 复核未通过: 0, 已结案: 0 }
  for (const entry of orders.value) base[entry.status] = (base[entry.status] ?? 0) + 1
  return base
})

function refresh(): void {
  proofs.value = listProofs()
  orders.value = listReworkOrders()
  legacy.value = listLegacyNeedFix()
  const current = order.value ? findReworkOrder(order.value.id) : undefined
  if (current && current.status === '办理中' && !current.remainingIssues.includes(fixIssue.value)) {
    fixIssue.value = current.remainingIssues[0] ?? fixIssue.value
  }
}

const legacy = ref(listLegacyNeedFix())
const legacyProof = ref<Record<string, string>>({})

function candidates(row: (typeof legacy.value)[number]) {
  return legacyCandidates(row)
}

function claimLegacyRow(row: (typeof legacy.value)[number]): void {
  const proofId = legacyProof.value[row.id]
  if (!proofId) {
    message.value = '请先选择一条有依据的旧稿'
    return
  }
  const result = claimLegacy(row.id, proofId, actor.value)
  message.value = result.message
  refresh()
  if (result.order) selectedOrder.value = result.order.id
}

function orderFor(proofId: string) {
  return orders.value.find((entry) => entry.proofId === proofId)
}

function issued(proofId: string): boolean {
  return printableProofs(proofs.value, proofs.value.find((entry) => entry.id === proofId)?.paper ?? '')
    .some((entry) => entry.id === proofId)
}

function create(proofId: string): void {
  const result = createReworkForProof(proofId, { acceptance: acceptance.value, reviewer: reviewer.value })
  message.value = result.message
  refresh()
  if (result.order) selectedOrder.value = result.order.id
}

function claim(): void {
  if (!order.value) return
  const result = claimRework(order.value.id, actor.value)
  message.value = result.message
  if (result.order) {
    refresh()
    fixIssue.value = result.order.remainingIssues[0] ?? '措辞'
  }
}

function handover(): void {
  if (!order.value) return
  const result = handOverRework(order.value.id, {
    checker: actor.value,
    acceptance: acceptance.value,
    fix: { issue: fixIssue.value, text: fixText.value, evidence: fixEvidence.value },
  })
  message.value = result.message
  refresh()
}

function complete(): void {
  if (!order.value) return
  const result = completeRework(order.value.id, {
    checker: actor.value,
    issue: fixIssue.value,
    text: fixText.value,
    evidence: fixEvidence.value,
    imageReady: fixIssue.value === '配图' ? imageReady.value : undefined,
  })
  message.value = result.message
  refresh()
}

function verify(): void {
  if (!order.value) return
  const result = verifyRework(order.value.id, {
    reviewer: reviewer.value,
    issues: verifyIssues.value.length ? [...verifyIssues.value] : undefined,
  })
  message.value = result.message
  // 每次验收后清空勾选，避免下一次误把已验项再次提交。
  verifyIssues.value = []
  refresh()
}

function fail(): void {
  if (!order.value) return
  const result = failReworkReview(order.value.id, { reviewer: reviewer.value, reason: reason.value })
  message.value = result.message
  refresh()
}

function legacyDone(reworkId: string): void {
  markLegacyHandled(reworkId)
  message.value = '旧需修改记录已标记办理'
  refresh()
}

function issueProof(proof: Proof): void {
  const latest = listProofs()
  const available = printableProofs(latest, proof.paper)
  if (!available.length) {
    message.value = '当前没有可签发校样'
    refresh()
    return
  }
  downloadPrintDocument(latest, proof.paper)
  message.value = `已签发考生件：${available.map((entry) => `${entry.version}版`).join('、')}`
  refresh()
}

function resetAll(): void {
  resetProofSeed()
  resetReworkData()
  message.value = '已恢复示例校样与返工数据'
  refresh()
}
</script>
