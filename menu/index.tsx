import { createRoot } from 'react-dom/client'
import { useSyncExternalStore } from 'react'
import { GlassTabs } from './vendor/glass-tabs'

const nav = document.querySelector('#mahiraSideRail .u040-nav')
if (nav) mountRail(nav)

function mountRail(nav: Element) {
  const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>('.u040-it'))
  const icons = links.map(link => {
    const icon = link.querySelector('svg')!.cloneNode(true) as SVGSVGElement
    icon.setAttribute('fill', 'none')
    icon.setAttribute('stroke', 'currentColor')
    icon.setAttribute('stroke-width', '1.8')
    icon.setAttribute('stroke-linecap', 'round')
    icon.setAttribute('stroke-linejoin', 'round')
    return <span className="rail-icon" dangerouslySetInnerHTML={{__html: icon.outerHTML}} />
  })

  // Keep existing navigation, browser history and drawer behavior.
  function subscribe(change: () => void) {
    const observer = new MutationObserver(change)
    observer.observe(nav, {subtree:true, attributes:true, attributeFilter:['aria-current'], childList:true, characterData:true})
    const langObserver = new MutationObserver(change)
    langObserver.observe(document.documentElement, {attributes:true, attributeFilter:['data-lang']})
    return () => { observer.disconnect(); langObserver.disconnect() }
  }
  function snapshot() {
    const activeIdx = Math.max(0, links.findIndex(link => link.hasAttribute('aria-current')))
    const lang = document.documentElement.dataset.lang || 'vi'
    return `${activeIdx}|${lang}`
  }
  function Menu() {
    const snap = useSyncExternalStore(subscribe, snapshot)
    const [value, lang] = snap.split('|')
    const options = links.map((link, i) => {
      const label = link.querySelector('span')!.textContent.trim()
      return { value: String(i), label, 'aria-label': label, icon: icons[i] }
    })
    return <GlassTabs aria-label={lang === 'en' ? 'Services' : 'Dịch vụ'} orientation="vertical" size="lg"
      options={options} value={value} onValueChange={id => links[Number(id)].click()} />
  }
  const mount = document.createElement('div')
  mount.className = 'rail-tabs'
  nav.after(mount)
  createRoot(mount).render(<Menu />)
}
import './expiry'
import './actions'
import './theme-switcher'
