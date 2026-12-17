// Makes the server-rendered pages quicker; every page works without it.
// - «+» and «−» update the basket in place instead of reloading the page.
// - Choosing a city or area shows its stores at once.
// - «فرستادن برای دیگران» opens the phone's share sheet; «چاپ» prints a receipt.
(() => {
  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-cart')) return;
    event.preventDefault();
    const submitter = event.submitter;
    const body = new FormData(form);
    if (submitter?.name) body.set(submitter.name, submitter.value);
    const ref = form.getAttribute('data-control');
    form.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(form.action, { method: 'POST', body, headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      // The same product may show twice (a page and its basket); update each.
      for (const el of document.querySelectorAll(`[data-control="${CSS.escape(ref)}"]`)) {
        el.outerHTML = data.control;
      }
      for (const el of document.querySelectorAll('[data-basket]')) el.outerHTML = data.basket;
      for (const el of document.querySelectorAll('[data-basket-count]')) el.textContent = data.count;
      const again = document.querySelector(
        `[data-control="${CSS.escape(ref)}"] button[value="${submitter?.value}"]`,
      );
      (again ?? document.querySelector(`[data-control="${CSS.escape(ref)}"] button`))?.focus();
    } catch {
      form.submit();
    }
  });

  for (const select of document.querySelectorAll('select[data-autosubmit]')) {
    select.addEventListener('change', () => select.form?.requestSubmit());
  }

  const print = document.querySelector('[data-print]');
  if (print) {
    print.hidden = false;
    print.addEventListener('click', () => window.print());
  }

  const share = document.querySelector('[data-share]');
  if (share && navigator.share) {
    share.hidden = false;
    share.addEventListener('click', () => {
      navigator.share({ title: document.title, url: location.href.split('#')[0] }).catch(() => {});
    });
  }
})();
