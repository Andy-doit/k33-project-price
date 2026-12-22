'use client';

import React, { useState } from 'react';
import { LogIn, AlertTriangle } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { useLogin } from '@/hooks/useAuth';

/** Màn đăng nhập: tên đăng nhập + mật khẩu. Tài khoản do Quản trị cấp. */
export function LoginScreen({ expired = false }: { expired?: boolean }) {
  const login = useLogin();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!username.trim() || !password) return;
    login.mutate({ username: username.trim(), password });
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-blue-50 to-slate-50 p-4">
      <div className="w-full max-w-sm overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {/* Vạch hai màu thương hiệu ở đỉnh thẻ */}
        <div className="flex h-1.5" aria-hidden="true">
          <span className="flex-[3] bg-k33-blue" />
          <span className="flex-1 bg-k33-orange" />
        </div>
        <div className="p-6">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh tĩnh nhỏ, không cần tối ưu ảnh */}
          <img src="/brand/k33-logo.png" alt="K33 Express & Logistics" className="h-14 w-auto" />
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">Hệ thống bảng giá K33</h1>
            <p className="text-xs text-slate-500">Đăng nhập bằng tài khoản Quản trị cấp cho bạn.</p>
          </div>
        </div>

        {expired && !login.isError && (
          <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.
          </p>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-2">
            <label htmlFor="login-username" className="text-xs font-semibold text-slate-700">
              Tên đăng nhập
            </label>
            <Input
              id="login-username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="login-password" className="text-xs font-semibold text-slate-700">
              Mật khẩu
            </label>
            <Input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {login.isError && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{login.error instanceof Error ? login.error.message : 'Không đăng nhập được.'}</span>
            </p>
          )}

          <Button variant="primary" type="submit" disabled={login.isPending || !username.trim() || !password}>
            <LogIn className="h-4 w-4" aria-hidden="true" />
            {login.isPending ? 'Đang đăng nhập…' : 'Đăng nhập'}
          </Button>
        </form>

        <p className="mt-4 text-[11px] text-slate-500">Quên mật khẩu? Nhờ Quản trị đặt lại.</p>
        </div>
      </div>
    </main>
  );
}
