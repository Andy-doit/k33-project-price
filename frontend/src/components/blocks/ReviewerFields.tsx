'use client';

import { useEffect, useId, useState } from 'react';
import { Checkbox, Input } from '@/components/ui';
import { loadReviewers } from '@/lib/assistant';
import { useMe } from '@/hooks/useAuth';

interface Props {
  name: string;
  onNameChange: (name: string) => void;
  /** Bỏ trống thì không hiện ô cam kết (vd. chỉ từ chối) */
  agreed?: boolean;
  onAgreedChange?: (agreed: boolean) => void;
  className?: string;
}

/**
 * Ai duyệt, áp dụng hay từ chối phải ghi đúng tên người đó.
 * Đã đăng nhập: tên lấy từ tài khoản, không sửa được (máy chủ cũng ghi theo tài khoản, không theo chữ gửi lên).
 * Chưa có phiên (chỉ gặp khi chạy thử riêng màn này): gõ tên, máy nhớ các tên đã dùng.
 */
export function ReviewerFields({ name, onNameChange, agreed, onAgreedChange, className = '' }: Props) {
  const listId = useId();
  const [reviewers, setReviewers] = useState<string[]>([]);
  const { data: me } = useMe();
  const accountName = me ? me.display_name?.trim() || me.username : '';

  useEffect(() => {
    if (accountName && name !== accountName) onNameChange(accountName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountName]);

  useEffect(() => {
    if (accountName) return;
    const names = loadReviewers();
    setReviewers(names);
    if (!name && names[0]) onNameChange(names[0]);
    // Chỉ điền sẵn một lần khi mở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {accountName ? (
        <p className="text-xs text-slate-700">
          Người duyệt: <span className="font-semibold text-slate-900">{accountName}</span>
        </p>
      ) : (
        <label className="flex max-w-[20rem] flex-col gap-1 text-xs text-slate-700">
          Người duyệt
          <Input
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            list={listId}
            maxLength={120}
            placeholder="Gõ tên của bạn"
            required
          />
          <datalist id={listId}>
            {reviewers.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
      )}
      {onAgreedChange && (
        <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
          <Checkbox checked={Boolean(agreed)} onChange={(e) => onAgreedChange(e.target.checked)} />
          <span>Tôi đã kiểm tra và chịu trách nhiệm về bảng giá này.</span>
        </label>
      )}
    </div>
  );
}
