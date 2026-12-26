import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import AuthGate from './components/AuthGate'
import PortalPage from './components/PortalPage'
import PublicEventCheckinPage from './components/PublicEventCheckinPage'
import PublicEventPortalPage from './components/PublicEventPortalPage'
import './index.css'
import './ui-enhancements.css'

const pathname = window.location.pathname
const isPortalRoute = pathname.startsWith('/portal/')
const isPublicEventCheckinRoute = /^\/event\/[^/]+\/checkin\/?$/i.test(pathname)
const isPublicEventPortalRoute = /^\/event\/[^/]+\/portal\/?$/i.test(pathname)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isPortalRoute ? (
      <PortalPage />
    ) : isPublicEventCheckinRoute ? (
      <PublicEventCheckinPage />
    ) : isPublicEventPortalRoute ? (
      <PublicEventPortalPage />
    ) : (
      <AuthGate>
        <App />
      </AuthGate>
    )}
  </React.StrictMode>
)
