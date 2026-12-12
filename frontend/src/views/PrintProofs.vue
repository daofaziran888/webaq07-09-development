<template>
  <section class="page">
    <header class="page-head">
      <div><h2>印制校样</h2><p class="page-desc">登记校样、核对印制范围并签发考生版。复核登记「需修改」会为被退回的校样生成一张可领取返工单。</p></div>
      <div class="page-actions">
        <button class="btn" type="button" data-testid="reset-proofs" @click="resetProofs">恢复示例校样</button>
      </div>
    </header>
    <form class="filter-bar" @submit.prevent="register">
      <label class="filter-item">试卷号<input v-model.trim="draft.paper" required></label>
      <label class="filter-item">题号<input v-model.trim="draft.number" required></label>
      <label class="filter-item">用途
        <select v-model="draft.audience"><option>考生</option><option>内部</option></select>
      </label>
      <label class="filter-item">校样正文<textarea v-model="draft.body" required /></label>
      <label class="filter-item">内部备注<input v-model="draft.note"></label>
      <button class="btn primary" type="submit">登记校样</button>
    </form>
    <p v-if="message" role="status" data-testid="proof-message">{{ message }}</p>
    <div class="table-scroll"><table class="data-table">
      <thead><tr><th>试卷号</th><th>题号</th><th>版本</th><th>用途</th><th>校样预览</th><th>内部备注</th><th>状态</th><th>返工单</th><th>办理</th></tr></thead>
      <tbody>
        <tr v-for="proof in proofs" :key="proof.id" :data-testid="`proof-${proof.id}`" :data-status="proof.status">
          <td>{{ proof.paper }}</td><td>{{ proof.number }}</td><td>{{ proof.version }}</td><td>{{ proof.audience }}</td>
          <td><div aria-label="校样预览" v-html="proofHTML(proof.body)" /></td>
          <td>{{ proof.note }}</td>
          <td>
            {{ proof.status }}
            <span v-if="proof.supersededBy" class="tag" data-testid="superseded">已被 {{ versionOf(proof.supersededBy) }} 替代</span>
          </td>
          <td data-testid="rework-cell">
            <span v-if="orderFor(proof.id)">{{ orderFor(proof.id)!.status }}（{{ orderFor(proof.id)!.id }}）</span>
            <span v-else>—</span>
          </td>
          <td class="row-actions">
            <button type="button" class="link" :data-testid="`approve-${proof.id}`" @click="decide(proof.id, '准印')">准印</button>
            <button type="button" class="link" :data-testid="`return-${proof.id}`" @click="decide(proof.id, '退回')">退回</button>
            <button
              v-if="proof.status === '退回' && !orderFor(proof.id)"
              type="button"
              class="link"
              :data-testid="`needfix-${proof.id}`"
              @click="needFix(proof.id)"
            >登记需修改并生成返工单</button>
          </td>
        </tr>
        <tr v-if="!proofs.length"><td colspan="9">暂无校样</td></tr>
      </tbody>
    </table></div>
    <form class="filter-bar" @submit.prevent="issue">
      <label class="filter-item">签发试卷号
        <select v-model="issuePaper" required><option disabled value="">选择试卷</option><option v-for="paper in papers" :key="paper">{{ paper }}</option></select>
      </label>
      <button class="btn" type="submit" :disabled="!available.length">下载考生校样</button>
      <p aria-live="polite">{{ available.length }} 题可签发；被替代正文和内部复核意见不进入考生件</p>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { proofHTML } from '@/proof/content'
import { listProofs, markProof, registerProof, resetProofSeed } from '@/proof/records'
import type { ProofInput, ProofStatus } from '@/proof/records'
import { downloadPrintDocument, printableProofs } from '@/proof/printing'
import { createReworkForProof, listReworkOrders, openReworkForProof } from '@/domain/rework'
import type { Acceptance } from '@/domain/rework'

const draft = reactive<ProofInput>({ paper: '', number: '', body: '', audience: '考生', note: '' })
const proofs = ref(listProofs())
const orders = ref(listReworkOrders())
const message = ref('')
const issuePaper = ref('')
const acceptance = ref<Acceptance>('统一验收')
const reviewer = ref('复核员·周')
const papers = computed(() => Array.from(new Set(proofs.value.map(proof => proof.paper))))
const available = computed(() => printableProofs(proofs.value, issuePaper.value))

function refresh(): void {
  proofs.value = listProofs()
  orders.value = listReworkOrders()
}

function versionOf(proofId?: string): string {
  return proofs.value.find((proof) => proof.id === proofId)?.version ?? '后续版本'
}

function orderFor(proofId: string) {
  return orders.value.find((order) => order.proofId === proofId)
}

function resetProofs(): void {
  resetProofSeed()
  refresh()
  issuePaper.value = ''
  message.value = '已恢复示例校样'
}

function register(): void {
  try {
    const proof = registerProof(draft)
    refresh()
    issuePaper.value = proof.paper
    draft.number = ''
    draft.body = ''
    draft.note = ''
    message.value = `校样已登记（版本${proof.version}）`
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
}

function decide(id: string, status: Exclude<ProofStatus, '待校'>): void {
  markProof(id, status)
  refresh()
  message.value = `校样已${status}`
}

function needFix(id: string): void {
  const proof = proofs.value.find((entry) => entry.id === id)
  if (!proof) return
  markProof(id, '退回')
  const result = createReworkForProof(id, { acceptance: acceptance.value, reviewer: reviewer.value })
  refresh()
  message.value = result.ok
    ? `已为${proof.version}版登记需修改，${result.message}`
    : result.message
}

function issue(): void {
  const latest = listProofs()
  if (!printableProofs(latest, issuePaper.value).length) {
    proofs.value = latest
    message.value = '当前试卷没有可签发考生校样'
    return
  }
  downloadPrintDocument(latest, issuePaper.value)
  message.value = '已下载考生校样'
}
</script>
