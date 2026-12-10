/** Chữ được phép đưa cho khách: chỉ tên hãng đã biết và thời gian giao, không in chữ trong file đại lý. */
const CARRIERS: Array<[RegExp, string]> = [
  [/\bUPS(?![A-Z])/i, 'UPS'],
  [/\bDHL(?![A-Z])/i, 'DHL'],
  [/\bFED\s?EX(?![A-Z])/i, 'FedEx'],
  [/\bTNT(?![A-Z])/i, 'TNT'],
  [/\bTOLL(?![A-Z])/i, 'TOLL'],
  [/\bAUS?\s?POST(?![A-Z])/i, 'AUPOST'],
  [/\bARAMEX(?![A-Z])/i, 'Aramex'],
];

export function publicServiceName(texts: Array<string | null | undefined>): string {
  for (const text of texts) {
    if (!text) continue;
    for (const [re, name] of CARRIERS) {
      if (re.test(text)) return name;
    }
  }
  return 'Chuyển phát quốc tế';
}

export function publicDeliveryTime(text: string | null | undefined): string | null {
  const m = /(\d{1,2})\s*[-–]\s*(\d{1,2})\s*(?:ngày|days?)/i.exec((text || '').normalize('NFC'));
  return m ? `${m[1]}–${m[2]} ngày` : null;
}

export function isLocalDelivery(destZone: string | null | undefined): boolean {
  return /GIAO\s*NỘI\s*ĐỊA|LOCAL\s*TRUCKING/i.test((destZone || '').normalize('NFC'));
}
