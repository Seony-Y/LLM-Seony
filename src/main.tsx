import '@fontsource/gowun-dodum/400.css'
import '@fontsource/hi-melody/400.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './app/App.tsx'
import { GUIDE_PATH, GuidePage } from './app/GuidePage.tsx'

// 사용 방법은 로그인하지 않아도 보도록 앱과 따로 연다.
const guide = location.pathname.replace(/\/+$/, '') === GUIDE_PATH

createRoot(document.getElementById('root')!).render(
  <StrictMode>{guide ? <GuidePage /> : <App />}</StrictMode>,
)
