import './styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FeedbackProvider } from '#ui/index.ts';
import { App } from './app.tsx';
import { AppNotices } from './layout/app-notices.tsx';
import { markDevice } from './lib/device.ts';
import { installScannerFix } from './lib/scanner.ts';
import { SessionProvider } from './lib/session.tsx';

installScannerFix();
markDevice();

const theme = localStorage.getItem('theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
if (localStorage.getItem('text-size') === 'large') document.documentElement.dataset.size = 'large';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      retry: (n, e) => n < 2 && (e as { status?: number }).status === 0,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <FeedbackProvider>
        <AppNotices />
        <SessionProvider>
          <App />
        </SessionProvider>
      </FeedbackProvider>
    </QueryClientProvider>
  </StrictMode>,
);
