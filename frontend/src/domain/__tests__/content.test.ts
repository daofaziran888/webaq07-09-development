// @ts-nocheck
import { describe, it, expect, vi, beforeEach } from 'vitest'

// proofHTML 依赖 DOM，这里用最小实现验证「只留正文和正常强调」这条规则。
class FakeElement {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase()
    this.attrs = attrs
    this.childNodes = []
    this.classList = {
      contains: (name) => (attrs.class ?? '').split(/\s+/).includes(name),
    }
  }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) }
  appendChild(node) { this.childNodes.push(node); return node }
  append(...nodes) { for (const node of nodes) this.childNodes.push(node) }
  get textContent() { return this.childNodes.map(n => n.textContent).join('') }
}
class FakeText {
  constructor(text) { this.nodeType = 3; this.textContent = text }
  get childNodes() { return [] }
}
class FakeFragment extends FakeElement {
  constructor() { super('#fragment'); this.nodeType = 11 }
}
class FakeTemplate extends FakeElement {
  constructor(source) { super('#template'); this.content = parse(source) }
  set innerHTML(value) { this.content = parse(value) }
}
class FakeWrapper extends FakeElement {
  constructor() { super('DIV') }
  get innerHTML() {
    return this.childNodes.map(renderNode).join('')
  }
}
const TOKEN = 'TOKEN'
function parse(source) {
  // 极简解析：只处理 p/em/strong/div/script 和文本
  const root = new FakeFragment()
  const stack = [root]
  const re = /<(\/)?([a-z]+)([^>]*)>|([^<]+)/g
  let match
  while ((match = re.exec(source))) {
    if (match[4]) { stack[stack.length - 1].appendChild(new FakeText(match[4])); continue }
    const [, closing, tag, attrText] = match
    if (closing) { stack.pop(); continue }
    const attrs = {}
    for (const attribute of attrText.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)) attrs[attribute[1]] = attribute[2] ?? ''
    const element = new FakeElement(tag, attrs)
    stack[stack.length - 1].appendChild(element)
    stack.push(element)
  }
  return root
}
function renderNode(node) {
  if (node.nodeType === 3) return node.textContent
  if (node.tagName === '#FRAGMENT') return node.childNodes.map(renderNode).join('')
  return `<${node.tagName.toLowerCase()}>${node.childNodes.map(renderNode).join('')}`
}
class FakeNode {}
FakeNode.TEXT_NODE = 3
vi.stubGlobal('Node', FakeNode)
vi.stubGlobal('Element', FakeElement)
vi.stubGlobal('document', {
  createElement: (tag) => tag === 'template' ? new FakeTemplate('') : tag === 'div' ? new FakeWrapper() : new FakeElement(tag),
  createTextNode: (text) => new FakeText(text),
  createDocumentFragment: () => new FakeFragment(),
})

import { proofHTML } from '@/proof/content'

describe('公开校样正文', () => {
  it('保留段落与正常强调', () => {
    const html = proofHTML('<p>正文 <strong>重点</strong> <em>强调</em></p>')
    expect(html).toContain('<p>正文')
    expect(html).toContain('<strong>重点')
    expect(html).toContain('<em>强调')
  })

  it('内部复核块整块丢弃，不把文字展开出来', () => {
    const html = proofHTML('<p>正文</p><div data-internal="true"><p>内部复核意见</p><p>旧版正文</p></div>')
    expect(html).toContain('正文')
    expect(html).not.toContain('内部复核意见')
    expect(html).not.toContain('旧版正文')
  })

  it('脚本样式不进入公开校样', () => {
    const html = proofHTML('<p>正文</p><script>alert(1)</script><style>p{}</style>')
    expect(html).not.toContain('alert')
    expect(html).not.toContain('style')
  })
})
