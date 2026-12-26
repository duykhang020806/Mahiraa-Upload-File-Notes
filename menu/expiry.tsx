import { createRoot } from 'react-dom/client'
import { useState, useSyncExternalStore } from 'react'
import {
  GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem, GlassDropdownMenuTrigger,
} from './vendor/glass-dropdown-menu'

function subscribeLang(change: () => void) {
  const observer = new MutationObserver(change)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-lang'] })
  return () => observer.disconnect()
}
function getLang() {
  return document.documentElement.dataset.lang || 'vi'
}

function ExpiryMenu({select}: {select: HTMLSelectElement}) {
  const [value, setValue] = useState(select.value)
  const lang = useSyncExternalStore(subscribeLang, getLang)
  const options = Array.from(select.options)
  const label = options.find(option => option.value === value)?.text
  function choose(next: string) {
    select.value = next
    setValue(next)
    select.dispatchEvent(new Event('change', {bubbles: true}))
  }
  const prefix = lang === 'en' ? 'Expires: ' : 'Thời hạn: '
  const listLabel = lang === 'en' ? 'Expiration' : 'Thời hạn'
  const selectedSuffix = lang === 'en' ? ', selected' : ', đang chọn'
  return <GlassDropdownMenu tempo="quick">
    <GlassDropdownMenuTrigger className="expiry-button glass-control" aria-label={prefix + label}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>
      </svg>
      {label}
      <svg className="expiry-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
        <path d="m5 9 7 7 7-7"/>
      </svg>
    </GlassDropdownMenuTrigger>
    <GlassDropdownMenuContent className="expiry-list" align="start" aria-label={listLabel}>
      {options.map(option => <GlassDropdownMenuItem key={option.value}
        className={option.value === value ? 'expiry-selected' : ''}
        aria-label={option.text + (option.value === value ? selectedSuffix : '')}
        onSelect={() => choose(option.value)}>
        <span aria-hidden="true" className="expiry-dot" />{option.text}
      </GlassDropdownMenuItem>)}
    </GlassDropdownMenuContent>
  </GlassDropdownMenu>
}

for (const dropdown of document.querySelectorAll<HTMLElement>('.custom-dropdown')) {
  const select = dropdown.querySelector('select') ?? document.querySelector<HTMLSelectElement>('#ttlSelect')
  if (!select) continue
  const mount = document.createElement('div')
  mount.className = 'expiry-root'
  dropdown.append(mount)
  createRoot(mount).render(<ExpiryMenu select={select} />)
}
