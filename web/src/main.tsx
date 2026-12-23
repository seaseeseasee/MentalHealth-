import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth.tsx';
import { App } from './App.tsx';
// Fonts are bundled with the app, so visitors make no request to a third party.
import '@fontsource/mitr/400.css';
import '@fontsource/mitr/500.css';
import '@fontsource/ibm-plex-sans-thai-looped/400.css';
import '@fontsource/ibm-plex-sans-thai-looped/500.css';
import '@fontsource/ibm-plex-sans-thai-looped/600.css';
import './styles.css';

import { setCustomAssessments } from '../../shared/assessments.ts';
import { request } from './api.ts';

// Assessments added by administrators are fetched before the first render so every page sees them like built-in ones.
// If the request fails the built-in assessments still work.
request<{ assessments: Parameters<typeof setCustomAssessments>[0] }>('GET', '/assessments/custom')
  .then((r) => setCustomAssessments(r.assessments))
  .catch(() => undefined)
  .then(() => {
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
  );
  });
