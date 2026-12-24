import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Field } from '@/components/features/admin/UsersScreen';
import { Input } from '@/components/ui';

describe('F162 Field gắn chữ gợi ý/lỗi vào ô nhập (fe-a11y: aria-invalid, aria-describedby)', () => {
  it('có lỗi: ô báo aria-invalid và trỏ tới câu lỗi', () => {
    render(
      <Field id="t-pw" label="Mật khẩu" hint="Ít nhất 8 ký tự." error="Còn thiếu 3 ký tự.">
        <Input id="t-pw" type="password" value="abcde" onChange={() => {}} />
      </Field>,
    );
    const input = screen.getByLabelText('Mật khẩu');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const msg = document.getElementById(input.getAttribute('aria-describedby') || '');
    expect(msg?.textContent).toBe('Còn thiếu 3 ký tự.');
  });

  it('chỉ có gợi ý: ô trỏ tới gợi ý, không báo lỗi', () => {
    render(
      <Field id="t-name" label="Tên" hint="Tên hiển thị.">
        <Input id="t-name" value="" onChange={() => {}} />
      </Field>,
    );
    const input = screen.getByLabelText('Tên');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(document.getElementById(input.getAttribute('aria-describedby') || '')?.textContent).toBe('Tên hiển thị.');
  });

  it('không có gợi ý/lỗi: không thêm thuộc tính', () => {
    render(
      <Field id="t-x" label="Ghi chú">
        <Input id="t-x" value="" onChange={() => {}} />
      </Field>,
    );
    const input = screen.getByLabelText('Ghi chú');
    expect(input.getAttribute('aria-describedby')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });
});
