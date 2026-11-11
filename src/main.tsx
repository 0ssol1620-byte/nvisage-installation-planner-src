import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
// corporate-site type (DL-50): Oswald display, JetBrains Mono labels, Noto Sans KR Black for Korean headings
import '@fontsource-variable/oswald';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/noto-sans-kr/900.css';
import './styles/tokens.css';
import './styles/app.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
