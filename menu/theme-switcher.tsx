import { createRoot } from 'react-dom/client'
import { useSyncExternalStore } from 'react'
import { GlassTabs } from './vendor/glass-tabs'

const switcher = document.querySelector<HTMLFieldSetElement>('.switcher')
if (switcher) mountThemeSwitcher(switcher)

function mountThemeSwitcher(switcher: HTMLFieldSetElement) {
  const labels = Array.from(switcher.querySelectorAll<HTMLLabelElement>('.switcher__option'))
  const inputs = labels
    .map(label => label.querySelector<HTMLInputElement>('input[type="radio"]'))
    .filter((input): input is HTMLInputElement => Boolean(input))

  if (inputs.length === 0) return

  const options = labels.map((label, i) => {
    const input = inputs[i]
    const title = label.getAttribute('title') || input.value
    const svg = label.querySelector('svg')!.cloneNode(true) as SVGSVGElement
    svg.removeAttribute('class')
    svg.querySelectorAll('[fill="var(--c)"]').forEach(el => {
      el.setAttribute('fill', 'currentColor')
    })
    return {
      value: input.value,
      label: '',
      'aria-label': title,
      icon: <span className="theme-tab-icon" dangerouslySetInnerHTML={{ __html: svg.outerHTML }} />,
    }
  })

  function subscribe(change: () => void) {
    const observer = new MutationObserver(change)
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] })
    const onInputChange = () => change()
    inputs.forEach(input => input.addEventListener('change', onInputChange))
    return () => {
      observer.disconnect()
      inputs.forEach(input => input.removeEventListener('change', onInputChange))
    }
  }

  function active() {
    const theme = document.body.dataset.theme
    if (theme && inputs.some(input => input.value === theme)) return theme
    return inputs.find(input => input.checked)?.value || inputs[0].value
  }

  function selectTheme(next: string) {
    const target = inputs.find(input => input.value === next)
    if (!target) return
    if (!target.checked) {
      target.click()
    } else {
      target.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }

  function ThemeTabs() {
    const value = useSyncExternalStore(subscribe, active)
    return (
      <GlassTabs
        aria-label="Chọn giao diện"
        orientation="horizontal"
        size="lg"
        highlightClassName=""
        options={options}
        value={value}
        onValueChange={selectTheme}
      />
    )
  }

  const mount = document.createElement('div')
  mount.className = 'theme-tabs'
  switcher.after(mount)
  createRoot(mount).render(<ThemeTabs />)
}
