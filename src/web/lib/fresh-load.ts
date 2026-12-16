/**
 * Loading a screen's code after the app was updated. The page in the window was built with the
 * previous version, which names code files the new version no longer has, so the import fails.
 * Loading the page again fetches the new version: do that once, and only fail (with the error
 * screen) when a fresh page cannot load it either.
 */
const KEY = 'reloaded-for-update';
/** A load that fails again within this time after a reload is a real failure, not an old page. */
const WINDOW_MS = 30_000;

export type FreshLoadEnv = {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  reload: () => void;
  now: () => number;
};

const browser = (): FreshLoadEnv => ({
  storage: sessionStorage,
  reload: () => location.reload(),
  now: () => Date.now(),
});

export function freshLoad<T>(load: () => Promise<T>, given?: FreshLoadEnv): () => Promise<T> {
  return async () => {
    const env = given ?? browser();
    try {
      return await load();
    } catch (error) {
      const last = Number(env.storage.getItem(KEY) ?? 0);
      if (env.now() - last < WINDOW_MS) throw error;
      env.storage.setItem(KEY, String(env.now()));
      env.reload();
      // The page is going away; never settle, so no error screen flashes before it does.
      return new Promise<T>(() => {});
    }
  };
}
