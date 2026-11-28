import { createBrowserRouter, Navigate } from 'react-router';
import { RequireAuth } from './auth/RequireAuth';
import { Layout } from './components/Layout';
import { ContactCreatePage } from './pages/ContactCreatePage';
import { ContactDetailPage } from './pages/ContactDetailPage';
import { ContactEditPage } from './pages/ContactEditPage';
import { ContactListPage } from './pages/ContactListPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { RouteError } from './pages/RouteError';

// A data router (rather than <BrowserRouter>) is needed for useBlocker, the unsaved-changes guard.
export const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { path: '/login', element: <LoginPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/', element: <Navigate to="/contacts" replace /> },
          { path: '/contacts', element: <ContactListPage /> },
          { path: '/contacts/new', element: <ContactCreatePage /> },
          { path: '/contacts/:id', element: <ContactDetailPage /> },
          { path: '/contacts/:id/edit', element: <ContactEditPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
