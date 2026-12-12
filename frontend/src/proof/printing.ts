import { proofHTML } from './content'
import type { Proof } from './records'

/**
 * 公开签发只取同一卷用途为考生、已准印、且没有被后续改版替代的题目正文。
 * 旧版甲被乙替代后，甲即使还留过准印记录也不再出现在考生件里。
 */
export function printableProofs(proofs: Proof[], paper: string): Proof[] {
  // 被后续改版点名替代的，以及自己已标了 supersededBy 的，都不进入公开签发件。
  const supersededIds = new Set(
    proofs.filter((proof) => proof.supersededBy).map((proof) => proof.id),
  )
  return proofs.filter(
    (proof) =>
      proof.paper === paper &&
      proof.audience === '考生' &&
      proof.status === '准印' &&
      !proof.supersededBy &&
      !supersededIds.has(proof.id),
  )
}

export function buildPrintDocument(proofs: Proof[], paper: string): string {
  const document = window.document.implementation.createHTMLDocument(`考生校样 ${paper}`)
  const heading = document.createElement('h1')
  heading.textContent = `考生校样 ${paper}`
  document.body.append(heading)
  for (const proof of printableProofs(proofs, paper)) {
    const section = document.createElement('section')
    const number = document.createElement('h2')
    number.textContent = `第 ${proof.number} 题`
    const body = document.createElement('div')
    // proofHTML 会剔除内部复核块，只保留正文、段落和正常强调。
    body.innerHTML = proofHTML(proof.body)
    section.append(number, body)
    document.body.append(section)
  }
  document.documentElement.lang = 'zh-CN'
  return '<!doctype html>\n' + document.documentElement.outerHTML
}

export function downloadPrintDocument(proofs: Proof[], paper: string): void {
  const url = URL.createObjectURL(new Blob([buildPrintDocument(proofs, paper)], { type:'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `proof-${paper}.html`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
