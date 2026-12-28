import { get } from 'node:https';
import { iikoHost, readItems } from './catalog';

export class IikoError extends Error {}
type Action = 'auth' | 'v2/entities/products/list' | 'v2/entities/products/group/list' | 'logout';
type Transport = (host: string, action: Action, params: Record<string,string>) => Promise<string>;

// The iikoServer GET protocol puts credentials in the upstream query. Bypass
// Next fetch caching, tracing and redirect handling. Never propagate the URL,
// the raw response or the underlying network error to the caller.
const request: Transport = (hostname, action, params) => new Promise((resolve, reject) => {
  const failure = new IikoError('Нет ответа iiko. Проверьте адрес сервера и повторите позже.');
  const limit = action === 'auth' || action === 'logout' ? 4096 : 24 * 1024 * 1024;
  const req = get({
    hostname, port:443, path:'/resto/api/' + action + '?' + new URLSearchParams(params),
    signal: AbortSignal.timeout(action === 'logout' ? 4000 : 15000),
    headers: {Accept: action.startsWith('v2/') ? 'application/json' : 'text/plain, */*'},
  }, res => {
    res.on('error', () => reject(failure));
    const status = res.statusCode ?? 0;
    if (status < 200 || status >= 300) {
      res.destroy();
      const reason = status === 401 || status === 403 ?
        (action === 'auth' ? 'iiko отклонила вход. Проверьте логин, пароль и разрешение на iikoServer API.' :
          'Вход выполнен, но iiko не разрешила чтение номенклатуры. Уточните права API у администратора.') :
        status === 404 || (status >= 300 && status < 400) ? 'Проверьте адрес iikoOffice и доступность API по пути /resto.' :
        'iiko не выполнила запрос. Проверьте доступность API и свободную лицензию.';
      reject(new IikoError(reason + ' (HTTP ' + status + ')'));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    res.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new IikoError('Ответ iiko слишком большой. Загрузите бланк через Excel.'));
        res.destroy();
      } else chunks.push(chunk);
    });
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').trim()));
  });
  req.on('error', () => reject(failure));
});

function list(body: string): unknown[] {
  try {
    const data: unknown = JSON.parse(body);
    if (Array.isArray(data)) return data;
  } catch { /* Do not include raw iiko error text. */ }
  throw new IikoError('Вход выполнен, но iiko не вернула список товаров. Проверьте доступ к номенклатуре API v2.');
}

export async function previewCatalog(server: string, login: string, pass: string, send = request) {
  const host = iikoHost(server);
  if (!host) throw new IikoError('Укажите адрес вида bar.iiko.it из настроек iikoOffice.');
  const key = await send(host, 'auth', {login, pass});
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(key)) {
    throw new IikoError('iiko не выдала ключ сеанса. Проверьте адрес, данные входа и доступ к API.');
  }
  let closed = false;
  let groups: unknown[] = [];
  let groupsAvailable = true;
  let products: unknown[];
  try {
    products = list(await send(host, 'v2/entities/products/list', {key, includeDeleted:'false'}));
    try {
      groups = list(await send(host, 'v2/entities/products/group/list', {key, includeDeleted:'false'}));
    } catch { groupsAvailable = false; }
  } finally {
    try { await send(host, 'logout', {key}); closed = true; } catch { /* Inform the owner. */ }
  }
  return {host, items:readItems(products, groups), groupsAvailable, closed};
}
