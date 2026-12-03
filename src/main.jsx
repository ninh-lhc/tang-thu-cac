import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { AppWorkspaceGate } from './AppWorkspaceGate.jsx'
import { installGlobalErrorHandlers } from './globalErrorHandler.js'

installGlobalErrorHandlers()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppWorkspaceGate />
  </StrictMode>,
)
