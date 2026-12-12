<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <p v-if="reworkHint" class="page-desc" data-testid="rework-hint">{{ reworkHint }}</p>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>

    <!-- 跨模块数据流交互面板 -->
    <section class="cross-module-panel">
      <header class="panel-header" @click="crossPanelOpen = !crossPanelOpen">
        <h3>跨模块数据流 &amp; 审校安全</h3>
        <span class="toggle-icon">{{ crossPanelOpen ? '▼' : '▶' }}</span>
      </header>
      <div v-if="crossPanelOpen" class="panel-body">
        <div class="panel-row">
          <div class="panel-col">
            <h4>模块关联图（共 {{ crossModuleLinks.length }} 条关系）</h4>
            <ul class="link-list">
              <li v-for="link in crossModuleLinks" :key="`${link.source_module}-${link.target_module}`">
                <span class="link-badge source">{{ link.source_module }}</span>
                <span class="link-arrow">→</span>
                <span class="link-badge target">{{ link.target_module }}</span>
                <span class="link-text">{{ link.relation }}</span>
                <p class="link-constraint">{{ link.constraint }}</p>
              </li>
            </ul>
          </div>
          <div class="panel-col">
            <h4>合规规则检查（共 {{ complianceResults.length }} 条）</h4>
            <ul class="compliance-list">
              <li v-for="rule in complianceResults" :key="rule.ruleName" :class="rule.passed ? 'pass' : 'fail'">
                <span class="compliance-icon">{{ rule.passed ? 'PASS' : 'FAIL' }}</span>
                <span class="compliance-name">{{ rule.ruleName }}</span>
                <span class="compliance-desc">{{ rule.description }}</span>
              </li>
            </ul>
          </div>
        </div>
        <footer class="panel-foot">
          <button class="btn" type="button" @click="refreshCrossPanel">刷新跨模块分析</button>
          <span class="refresh-hint">基于当前所有模块数据实时分析</span>
        </footer>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import {
  buildCrossModuleLinkGraph,
  runAllComplianceChecks,
  type CrossModuleLink,
} from '@/domain/cross-module'
import { createReworkForProof } from '@/domain/rework'
import { listProofs } from '@/proof/records'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const reworkHint = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    if (meta.key === 'review' && action === '提交复核') {
      // 复核登记「需修改」后，为被退回的原校样生成绑定返工单；原审校意见保持已核准。
      const conclusion = String(result.row?.['复核结论'] ?? '')
      if (conclusion.includes('需修改') || conclusion.includes('退回') || conclusion.includes('不通过')) {
        const proof =
          listProofs().find(
            (entry) =>
              entry.status === '退回' &&
              (entry.question === String(result.row?.['题目编号'] ?? '') ||
                entry.number === String(result.row?.['题目编号'] ?? '')),
          ) ?? listProofs().find((entry) => entry.status === '退回')
        const bound = proof
          ? createReworkForProof(proof.id, {
              acceptance: '统一验收',
              reviewer: String(result.row?.['经手审校员'] ?? '复核员'),
              reviewId: Number(result.row?.id),
            })
          : { ok: false, message: '该题没有可绑定的退回校样，返工单未生成' }
        reworkHint.value = bound.message
      }
    }
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

// 跨模块数据流面板
const crossPanelOpen = ref(false)
const crossModuleLinks = ref<CrossModuleLink[]>([])
const complianceResults = ref<{ ruleName: string; passed: boolean; description: string }[]>([])

function refreshCrossPanel() {
  crossModuleLinks.value = buildCrossModuleLinkGraph()
  complianceResults.value = runAllComplianceChecks()
}
refreshCrossPanel()

onMounted(reload)
</script>
