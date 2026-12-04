// Cloud Google Ads access. Reads the credentials from the GOOGLE_ADS_TOKENS environment value
// (JSON with client_id, client_secret, developer_token, refresh_token). Read-only: query() only.
import { GoogleAdsApi } from 'google-ads-api';
let _client = null, _t = null;
function tokens() {
  if (_t) return _t;
  _t = JSON.parse(process.env.GOOGLE_ADS_TOKENS || '{}');
  for (const k of ['client_id', 'client_secret', 'developer_token', 'refresh_token']) if (!_t[k]) throw new Error('GOOGLE_ADS_TOKENS is missing "' + k + '"');
  return _t;
}
export function customerFor(cid, loginCustomerId) {
  const t = tokens();
  _client = _client || new GoogleAdsApi({ client_id: t.client_id, client_secret: t.client_secret, developer_token: t.developer_token });
  const cust = _client.Customer({ customer_id: String(cid), refresh_token: t.refresh_token, login_customer_id: String(loginCustomerId) });
  return (gaql) => cust.query(gaql);
}
