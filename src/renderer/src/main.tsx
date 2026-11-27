import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { Boot } from './Boot'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boot />
  </StrictMode>
)
