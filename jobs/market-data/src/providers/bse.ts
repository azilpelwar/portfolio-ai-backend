import { yyyymmdd } from '../dates.js';
import { fetchBuffer } from '../retry.js';
import { BSE_HEADERS } from './headers.js';

export function bseBhavcopyUrl(isoDate: string): string {
  return `https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_${yyyymmdd(isoDate)}_F_0000.CSV`;
}

function bseHolidayPage(contentType: string, body: Buffer): boolean {
  if (contentType.toLowerCase().includes('html')) {
    return true;
  }
  const head = body.subarray(0, 64).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  return head.startsWith('<');
}

export async function downloadBseBhavcopy(isoDate: string): Promise<'holiday' | string> {
  const response = await fetchBuffer(
    bseBhavcopyUrl(isoDate),
    { headers: BSE_HEADERS },
    { retries: 2, provider: 'bse', target: isoDate },
  );
  if (response.status === 404 || (response.status === 200 && bseHolidayPage(response.contentType, response.body))) {
    return 'holiday';
  }
  if (response.status !== 200) {
    throw new Error(`bse bhavcopy ${isoDate} http ${response.status}`);
  }
  return response.body.toString('utf8');
}
