// The selected bar belongs to one tab. Pin the ID for the lifetime of the
// document, so late saves and pagehide events still target the previous bar.
let activeBar: string | null = null;
const key = 'barboss:workspace';
export function preferredBar() {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
export function rememberBar(id: string | null) {
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
    return true;
  } catch { return false; }
}
export function bindBar(id: string | null) {
  activeBar = id;
  rememberBar(id);
}
export function workspaceFetch(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (activeBar) headers.set('x-bar-id', activeBar);
  return fetch(path, { ...init, headers });
}
