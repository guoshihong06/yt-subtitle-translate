import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PopupApp } from './PopupApp';
import './popup.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('popup root missing');
}

createRoot(root).render(
  <StrictMode>
    <PopupApp />
  </StrictMode>,
);
