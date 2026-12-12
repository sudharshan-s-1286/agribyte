import React from 'react';
import ReactDOM from 'react-dom/client';
// Self-hosted fonts (no third-party font CDN): Inter for UI, Instrument Serif
// italic for the single emphasised word in hero headlines.
import '@fontsource-variable/inter/wght.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource-variable/noto-sans-tamil/wght.css';
import App from './App.jsx';
import './i18n/index.js';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
