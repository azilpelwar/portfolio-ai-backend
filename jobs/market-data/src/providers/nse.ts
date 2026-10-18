import { yyyymmdd } from '../dates.js';
import { fetchBuffer } from '../retry.js';
import { unzipFirstFile } from '../unzip.js';
import { NSE_HEADERS } from './headers.js';

export async function downloadNseBhavcopy(isoDate: string): Promise<'holiday' | string> {
  const url = `https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_${yyyymmdd(isoDate)}_F_0000.csv.zip`;
  const response = await fetchBuffer(
    url,
    { headers: NSE_HEADERS },
    { retries: 1, timeoutMs: 15_000, provider: 'nse', target: isoDate },
  );
  if (response.status === 404) {
    return 'holiday';
  }
  if (response.status !== 200) {
    throw new Error(`nse bhavcopy ${isoDate} http ${response.status}`);
  }
  if (response.body.subarray(0, 2).toString() === 'PK') {
    return unzipFirstFile(response.body);
  }
  return response.body.toString('utf8');
}
