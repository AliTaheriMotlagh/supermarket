// What a screen shows when it fails to load or breaks while drawing: a Persian explanation and a way
// out, in place of the router's English developer message.
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { Button, EmptyState } from '#ui/index.ts';

export function RouteError() {
  const error = useRouteError();
  const detail = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : String(error);
  return (
    <div className="grid min-h-dvh place-items-center bg-page p-6" role="alert">
      <EmptyState icon={<TriangleAlert />} title="این صفحه باز نشد">
        <p className="max-w-md text-sm text-ink-2">
          اگر برنامه تازه به‌روز شده، با بارگذاری دوباره درست می‌شود. اگر باز هم دیدید، برنامه را ببندید و
          دوباره باز کنید.
        </p>
        <div className="mt-3 flex gap-2">
          <Button icon={<RotateCcw />} onClick={() => location.reload()}>
            بارگذاری دوباره
          </Button>
          <Button variant="secondary" onClick={() => location.replace('/')}>
            صفحه اصلی
          </Button>
        </div>
        <p className="mt-4 text-xs text-ink-3" dir="ltr">
          {detail}
        </p>
      </EmptyState>
    </div>
  );
}
