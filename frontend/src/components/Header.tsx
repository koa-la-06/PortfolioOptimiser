import { BarChart3, Moon, Sun } from 'lucide-react'

type HeaderProps = {
  theme: 'light' | 'dark'
  onToggleTheme: () => void
}

export function Header({ theme, onToggleTheme }: HeaderProps) {
  return (
    <header className="app-header">
      <div className="app-header__brand">
        <div className="app-header__logo" aria-hidden="true">
          <BarChart3 className="app-header__icon" />
        </div>
        <div className="app-header__title">Portfolio Optimizer</div>
      </div>

      <button
        type="button"
        className="theme-toggle"
        aria-label="Toggle theme"
        onClick={onToggleTheme}
      >
        {theme === 'dark' ? <Sun className="theme-toggle__icon" /> : <Moon className="theme-toggle__icon" />}
      </button>
    </header>
  )
}
