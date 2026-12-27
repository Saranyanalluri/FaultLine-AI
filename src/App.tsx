import { BrowserRouter } from 'react-router-dom';
import { AppRoutes } from './app/router';
import { ToastProvider } from './components/ui';
import { AppStateProvider } from './state';

export default function App() {
  return (
    <BrowserRouter>
      <AppStateProvider>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </AppStateProvider>
    </BrowserRouter>
  );
}
