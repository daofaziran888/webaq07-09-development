import { createRouter, createWebHistory } from 'vue-router'

import PrintProofs from '@/views/PrintProofs.vue'
import ReworkView from '@/views/ReworkView.vue'
import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/print-proofs', name: 'print-proofs', component: PrintProofs },
    { path: '/rework', name: 'rework', component: ReworkView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
