import { createRoot } from 'react-dom/client'
import { GlassLayer } from './vendor/glass-layer'

// Keep the original element, listeners, accessible labels and status indicators.
// The glass canvas must be the first child of its host.
for (const host of document.querySelectorAll<HTMLElement>('.u001-btn, .code-tool-chip, #pasteBtn, #clearBtn, #pasteUrlBtn, #createQrBtn, .intro-badge, .reader-action')) {
  const content = Array.from(host.childNodes)
  host.dataset.glassHost = ''
  createRoot(host).render(<>
    <GlassLayer material="clear" pull={false} />
    <span className="action-content" ref={node => { if (node) node.append(...content) }} />
  </>)
}
