import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="welcome" style={{ marginTop: 80 }}>
          <h2>界面遇到异常</h2>
          <p className="muted" style={{ wordBreak: 'break-word' }}>
            {this.state.error.message}
          </p>
          <button
            className="primary"
            onClick={() => {
              this.setState({ error: null })
              window.location.reload()
            }}
          >
            重新加载界面
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
