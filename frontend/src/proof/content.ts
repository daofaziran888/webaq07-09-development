const PAPER_TAGS = new Set(['P', 'BR', 'EM', 'STRONG', 'OL', 'UL', 'LI'])

/** 工作台内部资料：整块丢弃，不能把文字展开到公开校样里。 */
const INTERNAL_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'META', 'LINK'])

function isInternal(node: Element): boolean {
  return (
    INTERNAL_TAGS.has(node.tagName) ||
    node.hasAttribute('data-internal') ||
    node.classList.contains('internal-note') ||
    node.classList.contains('internal-review')
  )
}

export function proofBody(source: string): DocumentFragment {
  const input = document.createElement('template')
  input.innerHTML = source

  function copy(parent: Node, output: Node): void {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        output.appendChild(document.createTextNode(node.textContent ?? ''))
        continue
      }
      if (!(node instanceof Element)) continue
      if (isInternal(node)) continue
      if (PAPER_TAGS.has(node.tagName)) {
        const element = document.createElement(node.tagName.toLowerCase())
        copy(node, element)
        output.appendChild(element)
      } else {
        copy(node, output)
      }
    }
  }

  const safe = document.createDocumentFragment()
  copy(input.content, safe)
  return safe
}

export function proofHTML(source: string): string {
  const wrapper = document.createElement('div')
  wrapper.append(proofBody(source))
  return wrapper.innerHTML
}
