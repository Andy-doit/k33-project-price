import { SetMetadata } from '@nestjs/common';

export const ROLES = ['ADMIN', 'OPS', 'SALES', 'CUSTOMER'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Quản trị',
  OPS: 'Vận hành (Ops)',
  SALES: 'Kinh doanh (Sales)',
  CUSTOMER: 'Khách hàng',
};

/** Nhóm hay dùng: nhân viên nội bộ, và người làm bảng giá */
export const STAFF: Role[] = ['ADMIN', 'OPS', 'SALES'];
export const PRICE_EDITORS: Role[] = ['ADMIN', 'OPS'];

export const ROLES_KEY = 'k33:roles';
export const PUBLIC_KEY = 'k33:public';

/**
 * Ai được gọi đường này. Đường không ghi @Roles hay @Public chỉ Quản trị gọi được (mặc định là chặn).
 * Quản trị luôn được gọi mọi đường nội bộ.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Đường không cần đăng nhập (kiểm tra sức khỏe, đăng nhập). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export const REQUIRES_COST_KEY = 'k33:requires-cost';

/** Đường trả giá vốn/tên nhà cung cấp mà không lọc được: Sales chưa được Quản trị cho xem giá vốn thì bị chặn. */
export const RequiresCost = () => SetMetadata(REQUIRES_COST_KEY, true);

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  canSeeCost: boolean;
  /** Tài khoản Khách hàng: thuộc khách nào; vai trò khác là null */
  customerId?: string | null;
}

/** Sales mặc định không thấy giá vốn và tên nhà cung cấp; Quản trị và Ops luôn thấy. */
export function seesCost(user: AuthUser | undefined): boolean {
  if (!user) return false;
  if (user.role === 'ADMIN' || user.role === 'OPS') return true;
  return user.role === 'SALES' && user.canSeeCost;
}
