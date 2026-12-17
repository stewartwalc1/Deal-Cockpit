import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import SignIn from './components/SignIn.jsx';
import { bootstrap } from './data/session.js';
import './index.css';

const root = createRoot(document.getElementById('root'));

// Load the signed-in user and their deals before the app renders, so pages
// can keep reading deals synchronously.
bootstrap().then(({ user, devAuth, error }) => {
  root.render(
    <StrictMode>
      {user ? (
        // BASE_URL is '/' locally and '/<app-name>/' when deployed under
        // sre.gep.com. Router needs it without the trailing slash.
        <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <App />
        </BrowserRouter>
      ) : (
        <SignIn devAuth={devAuth} error={error} />
      )}
    </StrictMode>
  );
});
