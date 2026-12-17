// The top bar is quiet while the server answers, and says so when it does not or when writes wait.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { connection } from '../lib/connection.ts';
import { ConnectionStatus } from './app-shell.tsx';

afterEach(() => {
  cleanup();
  act(() => connection.online(true));
});

describe('the connection status', () => {
  it('says nothing while all is well, then the lost connection, then the waiting writes', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ConnectionStatus />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe('');
    act(() => connection.online(false));
    expect(screen.getByRole('status').textContent).toContain('اتصال به سرور قطع است');
    act(() => connection.waiting(1));
    act(() => connection.waiting(1));
    expect(screen.getByRole('status').textContent).toContain('در صف ارسال: ۲');
    act(() => {
      connection.waiting(-1);
      connection.waiting(-1);
      connection.online(true);
    });
    expect(screen.getByRole('status').textContent).toBe('');
  });
});
