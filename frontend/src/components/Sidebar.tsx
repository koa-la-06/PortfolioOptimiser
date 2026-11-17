import type { ReactNode } from 'react'

type SidebarProps = {
  children: ReactNode
  footer: ReactNode
}

export function Sidebar({ children, footer }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="sidebar__scroll">{children}</div>
      <div className="sidebar__footer">{footer}</div>
    </aside>
  )
}
