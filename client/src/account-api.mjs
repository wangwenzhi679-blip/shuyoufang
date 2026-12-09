import { requestJson } from './api-client.mjs';

export function accountRequest(token, path = '', method = 'GET', body) {
  return requestJson(path || 'account', { token, method, body, errorMessage: '操作失败' });
}
