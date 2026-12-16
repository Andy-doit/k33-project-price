'use client';

import { useSyncExternalStore } from 'react';

/**
 * Khung tiến độ đọc file ở góc màn hình: nhớ các lượt đọc người dùng vừa gửi trên tab này,
 * lượt nào đã đóng, khung đang thu gọn hay mở. File gốc giữ trong bộ nhớ để còn đọc lại
 * khi máy chủ hỏi "file của đại lý nào" (tải lại trang thì mất file, phải chọn lại).
 */
interface TrayState {
  ids: string[];
  dismissed: string[];
  minimized: boolean;
}

const KEY = 'k33.uploadTray';
const EMPTY: TrayState = { ids: [], dismissed: [], minimized: false };
const files = new Map<string, File>();
const listeners = new Set<() => void>();
let state: TrayState = EMPTY;
let loaded = false;

function load(): TrayState {
  if (loaded || typeof window === 'undefined') return state;
  loaded = true;
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as Partial<TrayState> | null;
    if (raw) state = { ids: raw.ids ?? [], dismissed: raw.dismissed ?? [], minimized: Boolean(raw.minimized) };
  } catch {
    state = EMPTY;
  }
  return state;
}

function set(next: TrayState) {
  state = next;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Trình duyệt chặn lưu: khung vẫn chạy, chỉ mất khi tải lại trang
  }
  listeners.forEach((l) => l());
}

/** Gọi khi máy chủ nhận file: thêm vào khung và mở khung ra */
export function trackUpload(jobId: string, file?: File) {
  load();
  if (file) files.set(jobId, file);
  set({ ...state, ids: [...state.ids.filter((id) => id !== jobId), jobId], minimized: false });
}

export function dismissUploads(jobIds: string[]) {
  load();
  jobIds.forEach((id) => files.delete(id));
  set({ ...state, dismissed: [...state.dismissed, ...jobIds.filter((id) => !state.dismissed.includes(id))] });
}

export function setTrayMinimized(minimized: boolean) {
  load();
  set({ ...state, minimized });
}

export function uploadedFile(jobId: string): File | undefined {
  return files.get(jobId);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUploadTray(): TrayState {
  return useSyncExternalStore(subscribe, load, () => EMPTY);
}
