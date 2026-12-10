import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { store } from './store/store.ts';
import './index.css';

if (
  typeof window !== 'undefined' &&
  import.meta.env.PROD &&
  window.isSecureContext &&
  'serviceWorker' in navigator
) {
  registerSW({ immediate: false });
}

createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <App />
  </Provider>
);
