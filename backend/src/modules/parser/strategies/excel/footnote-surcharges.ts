import { ExtractedSurchargeRule } from './types';
import { detectCarrierCode, reviewIfUncertain, mapPeakRegionCode, detectUnitForAmount, resolveMentionCurrency, detectSurchargeCurrency, findMinimumAmount } from './money-detect';
import { detectRegion } from './cells';
import { analyzeMoneyText, parseVietnameseNumber } from '../../money-text';

export function extractInlineFootnoteSurcharges(
  grid: Record<number, Record<number, { val: string; ref: string }>>,
  sName: string,
  partnerId: string,
): ExtractedSurchargeRule[] {
  const rules: ExtractedSurchargeRule[] = [];
  const sortedRows = Object.keys(grid)
    .map(Number)
    .sort((a, b) => a - b);

  const carrierPrefix = detectCarrierCode(sName.toUpperCase());
  const cleanSheetSlug = sName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase().slice(0, 12);

  for (const rNum of sortedRows) {
    for (const cIdx in grid[rNum]) {
      const val = (grid[rNum][cIdx]?.val || '').trim();
      const cellRef = grid[rNum][cIdx]?.ref || `A${rNum}`;
      if (!val || val.length > 2000) continue;

      // File gõ tiếng Việt dạng tổ hợp thì "phụ thu" không khớp nếu không chuẩn hóa
      const lines = val.normalize('NFC').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let inPeakSection = false;

      for (const line of lines) {
        // 1. Go Green mandatory fee excluded from base rate (e.g. "*NOTE: GIÁ TRÊN CHƯA BAO GỒM PHÍ GO GREEN 4,752 VNĐ/KG")
        const goGreenMatch = line.match(
          /GO\s*GREEN[^0-9]*(\d+(?:[.,]\d+)?)\s*(k|tr|vnđ|vnd|đ)?\s*(\/kg|\/bill)?/i,
        );
        if (goGreenMatch) {
          let amount = parseFloat(goGreenMatch[1].replace(/\./g, '').replace(/,/g, ''));
          if ((goGreenMatch[2] || '').toLowerCase() === 'k') amount *= 1000;
          if (amount > 0) {
            rules.push(reviewIfUncertain({
              partnerId,
              ruleCategory: 'MANDATORY_FEE',
              chargeScope: 'MANDATORY_BASELINE',
              targetRegion: 'ALL',
              serviceCode: `${carrierPrefix}_${cleanSheetSlug}`,
              commodityCode: `${carrierPrefix}_GO_GREEN`,
              commodityNameVi: 'Phí Go Green (Chưa bao gồm trong cước)',
              surchargeAmount: amount,
              surchargeUnit: goGreenMatch[3] && /\/bill/i.test(goGreenMatch[3]) ? 'PER_SHIPMENT' : 'PER_KG',
              sourceSheetName: sName,
              sourceRowIndex: rNum,
              notes: `Ô ${cellRef}: ${line}`,
            }, line));
          }
          continue;
        }

        // 2. Peak Season Fee block header ("**CHƯA BAO GỒM PHÍ CAO ĐIỂM:")
        if (/PHÍ\s*CAO\s*ĐIỂM|PEAK\s*SEASON/i.test(line)) {
          inPeakSection = true;
          const sameLineMatch = line.match(
            /PHÍ\s*CAO\s*ĐIỂM[^0-9]*(\d+(?:[.,]\d+)?)\s*(k|tr|vnđ|vnd|đ)?\s*(\/kg|\/bill)?/i,
          );
          if (sameLineMatch) {
            let amount = parseFloat(sameLineMatch[1].replace(/\./g, '').replace(/,/g, ''));
            if ((sameLineMatch[2] || '').toLowerCase() === 'k') amount *= 1000;
            if (amount > 0) {
              rules.push(reviewIfUncertain({
                partnerId,
                ruleCategory: 'MANDATORY_FEE',
                chargeScope: 'MANDATORY_BASELINE',
                targetRegion: 'ALL',
                serviceCode: `${carrierPrefix}_${cleanSheetSlug}`,
                commodityCode: `${carrierPrefix}_PEAK_ALL`,
                commodityNameVi: 'Phí cao điểm (Chưa bao gồm)',
                surchargeAmount: amount,
                surchargeUnit: sameLineMatch[3] && /\/bill/i.test(sameLineMatch[3]) ? 'PER_SHIPMENT' : 'PER_KG',
                sourceSheetName: sName,
                sourceRowIndex: rNum,
                notes: `Ô ${cellRef}: ${line}`,
              }, line));
            }
          }
          continue;
        }

        if (inPeakSection) {
          const peakLineMatch = line.match(
            /^([^:]{2,60}):\s*(\d+(?:[.,]\d+)?)\s*(k|tr|vnđ|vnd|đ)?\s*(\/kg|\/bill)?/i,
          );
          if (peakLineMatch) {
            const regionLabel = peakLineMatch[1].trim();
            let amount = parseFloat(peakLineMatch[2].replace(/\./g, '').replace(/,/g, ''));
            if ((peakLineMatch[3] || '').toLowerCase() === 'k') amount *= 1000;
            const targetRegion = mapPeakRegionCode(regionLabel);
            if (amount > 0) {
              rules.push(reviewIfUncertain({
                partnerId,
                ruleCategory: 'MANDATORY_FEE',
                chargeScope: 'MANDATORY_BASELINE',
                targetRegion,
                serviceCode: `${carrierPrefix}_${cleanSheetSlug}`,
                commodityCode: `${carrierPrefix}_PEAK_${targetRegion}`,
                commodityNameVi: `Phí cao điểm — ${regionLabel}`,
                surchargeAmount: amount,
                surchargeUnit: peakLineMatch[4] && /\/bill/i.test(peakLineMatch[4]) ? 'PER_SHIPMENT' : 'PER_KG',
                sourceSheetName: sName,
                sourceRowIndex: rNum,
                notes: `Ô ${cellRef}: Chưa gồm Phí cao điểm (${line})`,
              }, line));
              continue;
            }
          } else {
            inPeakSection = false;
          }
        }

        // Miễn/giảm chỉ khi đạt mức cân: chưa tự tính, không được biến thành miễn trừ vô điều kiện
        if (/miễn[^.]{0,60}(?:>|trên)\s*\d+\s*kg/i.test(line)) {
          rules.push({
            partnerId,
            ruleCategory: 'UNSUPPORTED_RULE',
            chargeScope: 'SHIPMENT_CONDITIONAL',
            targetRegion: detectRegion(sName.toUpperCase(), line.toUpperCase()),
            commodityCode: `WAIVER_${cleanSheetSlug.slice(0, 10)}_${rNum}_${rules.length}`.slice(0, 36),
            commodityNameVi: line.slice(0, 80),
            surchargeAmount: 0,
            surchargeUnit: 'NOTE_ONLY',
            sourceSheetName: sName,
            sourceRowIndex: rNum,
            notes: `Ô ${cellRef} (miễn giảm theo mức cân, chưa tự tính): ${line}`,
          });
          continue;
        }

        // "Hàng Loa phụ thu 1,500,000/1cái" (không có dấu hai chấm)
        const plainSurcharge = line.match(/^[-•*\s]*((?:hàng|thịt)[^:]{0,80}?)\s+phụ\s*thu\s+(?=\d)/i);
        if (plainSurcharge) {
          const money = analyzeMoneyText(line);
          const first = money.amounts[0];
          if (first && first.value > 0) {
            rules.push({
              partnerId,
              ruleCategory: 'COMMODITY',
              chargeScope: 'SHIPMENT_CONDITIONAL',
              targetRegion: detectRegion(sName.toUpperCase(), line.toUpperCase()),
              commodityCode: `INLINE_${sName.replace(/[^A-Za-z0-9]/g, '_').slice(0, 12)}_${rNum}_${rules.length}`,
              commodityNameVi: plainSurcharge[1].trim().slice(0, 80),
              surchargeAmount: first.value,
              surchargeUnit: detectUnitForAmount(line, money.amounts, first),
              currency: resolveMentionCurrency(first, money.amounts, line),
              sourceSheetName: sName,
              sourceRowIndex: rNum,
              ruleStatusOverride: 'NEED_REVIEW',
              notes: `Ô ${cellRef}: ${line}`,
            });
            continue;
          }
        }

        // 2b. Exemptions (e.g. UPS B48 "Giá đã bao gồm VAT 8%..., Miễn AHC , Dân Cư , VSVX", "Miễn LPS : Min 40kg")
        if (/\bmiễn\s+(?:ahc|dân\s*cư|vsvx|lps|kdc|vùng\s*xa)/i.test(line)) {
          const exemptFlags: string[] = [];
          if (/\bahc\b/i.test(line)) exemptFlags.push('AHC');
          if (/\bvsvx\b|vùng\s*xa/i.test(line)) exemptFlags.push('VSVX');
          if (/dân\s*cư/i.test(line)) exemptFlags.push('RESIDENTIAL');
          if (/\blps\b/i.test(line)) exemptFlags.push('LPS');
          if (/\bkdc\b/i.test(line)) exemptFlags.push('KDC');
          if (exemptFlags.length > 0) {
            rules.push({
              partnerId,
              ruleCategory: 'EXEMPTION',
              chargeScope: 'SHIPMENT_CONDITIONAL',
              targetRegion: detectRegion(sName.toUpperCase(), line.toUpperCase()),
              serviceCode: `${carrierPrefix}_${cleanSheetSlug}`,
              commodityCode: `EXEMPT_${cleanSheetSlug}_${rNum}_${rules.length}`.slice(0, 36),
              commodityNameVi: `Miễn phụ phí: ${exemptFlags.join(', ')}`,
              surchargeAmount: 0,
              surchargeUnit: 'NOTE_ONLY',
              tiersJson: JSON.stringify({ exemptFlags, rawNote: line.trim() }),
              sourceSheetName: sName,
              sourceRowIndex: rNum,
              notes: `Ô ${cellRef}: ${line.trim()}`,
            });
            continue;
          }
        }

        // 2c. Package/Weight limits (e.g. "Tối đa 22kg/kiện", "Tối thiểu 12kg/kiện", "Max 29kg")
        if (/(?:trọng\s*lượng\s*tối\s*đa|trọng\s*lượng\s*tối\s*thiểu|tối\s*thiểu\s*\d+\s*kg\/kiện|không\s*nhận\s*kiện\s*hàng.*quá\s*\d+\s*kg)/i.test(line)) {
          rules.push({
            partnerId,
            ruleCategory: 'LIMIT',
            chargeScope: 'SHIPMENT_CONDITIONAL',
            targetRegion: detectRegion(sName.toUpperCase(), line.toUpperCase()),
            serviceCode: `${carrierPrefix}_${cleanSheetSlug}`,
            commodityCode: `LIMIT_${cleanSheetSlug}_${rNum}_${rules.length}`.slice(0, 36),
            commodityNameVi: line.trim().slice(0, 80),
            surchargeAmount: 0,
            surchargeUnit: 'NOTE_ONLY',
            sourceSheetName: sName,
            sourceRowIndex: rNum,
            notes: `Ô ${cellRef}: ${line.trim()}`,
          });
          continue;
        }

        // 3. Inline surcharge footnote — enforce Code conditional classifier (nếu, khi bị, return, quá khổ, AHC, VSVX, ABF, EMPP...)
        const match = line.match(
          /(phụ\s*thu[^:]{2,60}|hàng\s+[^:]{2,55}|chi\s*phí\s*phát\s*sinh[^:]{2,60}|empp\s*phí[^:]{0,20}|phí\s*kiểm[^:]{0,30}):\s*(?:phụ\s*thu:\s*)?(\d+(?:[.,]\d+)?)\s*(k|tr|đ|vnd|vnđ|bảng|gbp|cad|aud|eur|€|usd|\$)?\s*(\/kg|\/bill|\/kiện|\/kien|\/lo|\/lô)?/i,
        );
        if (match) {
          const label = match[1].trim();
          let detectedCurrency = detectSurchargeCurrency(`${match[3] || ''} ${line}`);
          let amount = parseVietnameseNumber(match[2]);
          const lineMoney = analyzeMoneyText(line);
          const labelledMoney = lineMoney.amounts.find((m) => m.index >= (match.index ?? 0));
          if (labelledMoney) {
            amount = labelledMoney.value;
            detectedCurrency = resolveMentionCurrency(labelledMoney, lineMoney.amounts, line);
          }
          const minSurchargeAmount = findMinimumAmount(line);
          const leadingClause = line.slice(0, (match.index ?? 0) + match[0].length);
          const isConditionalEvent =
            /thuốc\s*cấm|hàng\s*cấm|cấm\s*nhập|tiêu\s*h(?:uỷ|ủy)|tịch\s*thu|nếu|khi\s*bị|return|kết\s*nối\s*lại|quá\s*khổ|quá\s*cân|\bahc\b|vùng\s*sâu|vùng\s*xa|\babf\b|\bempp\b|phạt|sai\s*địa\s*chỉ|thay\s*đổi\s*địa\s*chỉ|giao\s*hàng\s*lại|phát\s*hàng\s*lại|kiểm\s*tại\s*australia|dân\s*cư|lưu\s*kho/i.test(
              leadingClause,
            );
          if (amount > 0) {
            rules.push(reviewIfUncertain({
              partnerId,
              ruleCategory: isConditionalEvent ? 'CONDITION_NOTE' : 'COMMODITY',
              chargeScope: 'SHIPMENT_CONDITIONAL',
              targetRegion: detectRegion(sName.toUpperCase(), line.toUpperCase()),
              commodityCode: `${isConditionalEvent ? 'COND' : 'INLINE'}_${sName.replace(/[^A-Za-z0-9]/g, '_').slice(0, 12)}_${rNum}_${rules.length}`,
              commodityNameVi: isConditionalEvent ? line.slice(0, 80) : label,
              surchargeAmount: amount,
              surchargeUnit: detectUnitForAmount(line, lineMoney.amounts, labelledMoney),
              currency: detectedCurrency,
              minSurchargeAmount,
              sourceSheetName: sName,
              sourceRowIndex: rNum,
              notes: `Ô ${cellRef}: ${line.trim()}`,
            }, line));
            continue;
          }
        }

        // 3b. Conditional prose surcharges without colon (e.g. "Phí kiểm tại Australia ... 250 AUD/lô", "Charge 50$ / Kiện", "80 EUR/kiện")
        if (
          /thuốc\s*cấm|hàng\s*cấm|nếu|khi\s*bị|return|quá\s*khổ|quá\s*cân|\bahc\b|\bempp\b|phạt|sai\s*địa\s*chỉ|phát\s*lại|kiểm\s*tại\s*australia/i.test(
            line,
          ) &&
          /\d+/.test(line)
        ) {
          const condMoney = analyzeMoneyText(line);
          const first = condMoney.amounts[0];
          const cAmt = first?.value ?? 0;
          const condCur = first
            ? resolveMentionCurrency(first, condMoney.amounts, line)
            : detectSurchargeCurrency(line);
          if (cAmt > 0) {
            rules.push(reviewIfUncertain({
              partnerId,
              ruleCategory: 'CONDITION_NOTE',
              chargeScope: 'SHIPMENT_CONDITIONAL',
              targetRegion: detectRegion(sName.toUpperCase(), line.toUpperCase()),
              commodityCode: `COND_${cleanSheetSlug.slice(0, 10)}_${rNum}_${rules.length}`.slice(0, 36),
              commodityNameVi: line.trim().slice(0, 80),
              surchargeAmount: cAmt,
              surchargeUnit: detectUnitForAmount(line, condMoney.amounts, first),
              currency: condCur,
              sourceSheetName: sName,
              sourceRowIndex: rNum,
              notes: `Ô ${cellRef}: ${line.trim()}`,
            }, line));
            continue;
          }
        }

        // 4. Preserve unimplemented formula/unit rules cleanly as UNSUPPORTED_RULE / NEED_REVIEW (block false IATA country code "M3" Madeira)
        const isMadeiraCode = /^m3$/i.test(line.trim());
        const hasVolumeFormula =
          /\bCBM\b|\bPALLET\b|nấc\s*đầu|kg\s*tiếp\s*theo|bảo\s*hiểm[^.\n]{0,30}%|phí\s*nhu\s*cầu|vượt\s*giới\s*hạn/i.test(line) ||
          (/\bm3\b/i.test(line) && !isMadeiraCode && /(?:\d+\s*m3|\/m3|thể\s*tích|dài|rộng|cao|cbm)/i.test(line));
        // "+1KG TIẾP THEO" đứng một mình là nhãn mốc cân của bảng cước, không phải quy tắc còn thiếu:
        // step-table đã tính vào giá, mức nào không tính được thì báo giá tự chặn
        const isWeightRowLabel = /^\+\s*\d+(?:[.,]\d+)?\s*kgs?\s*tiếp\s*theo\s*$/i.test(line.trim());
        if (hasVolumeFormula && !isWeightRowLabel && line.length <= 240) {
          const isMandatoryLike = /chưa\s*(?:bao\s*)?gồm|bắt\s*buộc|đã\s*bao\s*gồm\s*cbm/i.test(line);
          rules.push({
            partnerId,
            ruleCategory: 'UNSUPPORTED_RULE',
            chargeScope: isMandatoryLike ? 'MANDATORY_BASELINE' : 'SHIPMENT_CONDITIONAL',
            targetRegion: detectRegion(sName.toUpperCase(), line.toUpperCase()),
            commodityCode: `UNSUP_${cleanSheetSlug.slice(0, 10)}_${rNum}_${rules.length}`.slice(0, 36),
            commodityNameVi: line.slice(0, 75),
            surchargeAmount: 0,
            surchargeUnit: 'NOTE_ONLY',
            sourceSheetName: sName,
            sourceRowIndex: rNum,
            notes: `Ô ${cellRef} [UNSUPPORTED_RULE]: ${line}`,
          });
        }
      }
    }
  }
  return rules;
}
