import { ShoppingBasket } from 'lucide-react';

/** While the app opens: the same mark as the page shown before the scripts load, so nothing flashes. */
export function Splash() {
  return (
    <div className="fixed inset-0 grid place-items-center bg-page" role="status" aria-label="در حال باز شدن">
      <span className="grid size-16 animate-pulse place-items-center rounded-[18px] bg-primary text-primary-ink">
        <ShoppingBasket className="size-[30px]" />
      </span>
    </div>
  );
}
