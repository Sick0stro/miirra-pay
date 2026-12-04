import React from 'react';
import { createRoot } from 'react-dom/client';
import { ClerkProvider } from '@clerk/react';
import App from './App';
import './index.css';

const PK = (import.meta as any).env?.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;
// `mp_clerk` marks a BUILD that has Clerk configured, but it must NOT be what
// decides whether a stored session restores: reading a static build marker as a
// session flag made every production reload show the sign-in screen even with a
// valid token. The store now restores from the token and only treats a Clerk
// session as authoritative for its own 401 handling.
if (PK) localStorage.setItem('mp_clerk', '1');

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {PK ? (
      <ClerkProvider publishableKey={PK} afterSignOutUrl="/">
        <App />
      </ClerkProvider>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);