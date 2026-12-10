import { Injectable } from '@nestjs/common';
import { FuelStatus } from '@domain/models';
import { AiGatewayService } from '@infrastructure/ai-gateway/ai-gateway.service';

export interface ExtractedAiItem {
  partnerId: string;
  partnerName: string;
  serviceCode: string;
  serviceName: string;
  regionCode: string;
  destZone: string;
  weightFrom: number;
  weightTo: number;
  baseRate: number;
  fuelStatus: FuelStatus;
  pageNumber: number;
  boundingBox: [number, number, number, number]; // [ymin, xmin, ymax, xmax] 0..1000 scale
  rawText: string;
  confidenceLabel: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface VisionParseOutcome {
  items: ExtractedAiItem[];
  aiUsed: boolean;
  aiStatus: string;
  aiWarning?: string;
}

@Injectable()
export class AiVisionParserStrategy {
  constructor(private readonly aiGateway: AiGatewayService) {}

  /**
   * Bóc tách bảng cước từ ảnh chụp hoặc file PDF scan qua Multimodal Vision AI.
   * Tuân thủ 08_AGENT-01 & Rule BE-32:
   * - Không bao giờ sinh dữ liệu Mock giả khi thiếu API key hoặc AI lỗi.
   * - Không tự ý tính toán ALL-IN hay duyệt giá.
   */
  public async parseImageBuffer(
    buffer: Buffer,
    mimeType: string,
    partnerName: string = 'ĐỐI TÁC ẢNH',
    partnerId: string = 'AI_VISION',
  ): Promise<VisionParseOutcome> {
    const result = await this.aiGateway.extractRateTableFromImage(buffer, mimeType);

    if (result.status === 'SUCCESS' && result.rows.length > 0) {
      return {
        aiUsed: true,
        aiStatus: 'SUCCESS',
        items: result.rows.map((row) => ({
          partnerId,
          partnerName,
          serviceCode: `${partnerId}_${row.region_code || 'USA'}_AI`,
          serviceName: `${partnerName} · ${row.service_name || 'Bảng cước trích xuất từ ảnh'}`,
          regionCode: row.region_code || 'USA',
          destZone: row.dest_zone || 'Toàn vùng',
          weightFrom: row.weight_from,
          weightTo: row.weight_to,
          baseRate: row.base_rate,
          fuelStatus: row.fuel_status || 'UNKNOWN',
          pageNumber: 1,
          boundingBox: row.bounding_box || [100, 100, 200, 200],
          rawText: row.raw_text || `${row.weight_to}kg: ${row.base_rate.toLocaleString()} đ`,
          confidenceLabel: 'HIGH',
        })),
      };
    }

    return {
      items: [],
      aiUsed: false,
      aiStatus: result.status,
      aiWarning:
        result.errorMessage ||
        'AI Vision chưa sẵn sàng nên chưa thể đọc file ảnh/PDF. Hệ thống không sinh dữ liệu giả.',
    };
  }
}
