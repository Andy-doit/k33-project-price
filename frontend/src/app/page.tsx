'use client';

import { Button } from '@/components/ui';
import React, { useState, useEffect } from 'react';
import {
  FileSpreadsheet,
  Calculator,
  Layers,
  Globe,
  ArrowUpDown,
  History,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Info,
  X,
  Menu,
  KeyRound,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import { useAiConfig, useReadiness, useBatches } from '@/hooks/usePricingQueries';
import { OfflineStatusBar } from '@/components/features/OfflineStatusBar';
import { UploadDrawer } from '@/components/features/UploadDrawer';
import { SkillsScreen } from '@/components/features/SkillsScreen';
import { AppSidebar } from '@/components/blocks/AppSidebar';
import { AiConfigModal } from '@/components/blocks/AiConfigModal';
import { IntakeGateTab } from '@/components/features/IntakeGateTab';
import { RatesMatrixTab } from '@/components/features/RatesMatrixTab';
import { QuoteSimulatorTab, type QuotePrefill } from '@/components/features/QuoteSimulatorTab';
import { CompareQuotesTab } from '@/components/features/CompareQuotesTab';
import { QuoteSnapshotsTab } from '@/components/features/QuoteSnapshotsTab';
import { CatalogAndZonesTab } from '@/components/features/CatalogAndZonesTab';
import { AiSettingsTab } from '@/components/features/AiSettingsTab';
import { MandatoryFeesCard } from '@/components/blocks/MandatoryFeesCard';
import type { ToastNotice } from '@/types/pricing';

type NavKey = 'intake' | 'skills' | 'catalog' | 'compare' | 'rates' | 'quote' | 'snapshots' | 'ai-settings';

const NAV_META: Record<NavKey, { title: string; subtitle: string }> = {
  intake: {
    title: 'Kiểm Duyệt Bảng Giá',
    subtitle: 'Kiểm tra giá đọc từ file của nhà cung cấp trước khi dùng để báo giá.',
  },
  skills: {
    title: 'Bộ Skill Đại Lý',
    subtitle: 'Quản lý, kiểm tra và xuất file (.md / .json) các bộ Skill đã học từ quy trình hỏi-đáp.',
  },
  catalog: {
    title: 'Phiên Bản & Bản Đồ Zone',
    subtitle: 'Theo dõi lịch sử phiên bản bảng giá đối tác và tra cứu Zone DHL/UPS theo quốc gia.',
  },
  rates: {
    title: 'Kho Bảng Giá P0',
    subtitle: 'Tra cứu các bảng cước đang áp dụng theo từng tuyến và mức cân.',
  },
  compare: {
    title: 'So Sánh Giá Đa Hãng (P1)',
    subtitle: 'Tìm tuyến rẻ nhất giữa các hãng theo nước nhận và copy báo giá gửi khách.',
  },
  quote: {
    title: 'Tính Giá Nhanh',
    subtitle: 'Mô phỏng báo giá chi tiết 3 cấp độ theo thông số kiện hàng thực tế.',
  },
  snapshots: {
    title: 'Lịch Sử Báo Giá',
    subtitle: 'Tra cứu lại các phiếu báo giá đã phát hành và in/xuất PDF gửi khách.',
  },
  'ai-settings': {
    title: 'Quản Lý API Key & AI',
    subtitle: 'Chọn AI đọc bảng giá và nhập API Key.',
  },
};

const VALID_NAVS: readonly NavKey[] = [
  'intake',
  'skills',
  'catalog',
  'rates',
  'compare',
  'quote',
  'snapshots',
  'ai-settings',
];

function readTabFromUrl(): NavKey {
  if (typeof window === 'undefined') return 'intake';
  const param = new URLSearchParams(window.location.search).get('tab');
  return VALID_NAVS.includes(param as NavKey) ? (param as NavKey) : 'intake';
}

export default function Home() {
  const [activeNav, setActiveNav] = useState<NavKey>('intake');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [pendingSnapCode, setPendingSnapCode] = useState<string>('');
  const [quotePrefill, setQuotePrefill] = useState<QuotePrefill | null>(null);
  const [uploadOpen, setUploadOpen] = useState<boolean>(false);
  const [aiConfigOpen, setAiConfigOpen] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [notice, setNotice] = useState<ToastNotice | null>(null);

  useEffect(() => {
    setActiveNav(readTabFromUrl());
    const onPopState = () => setActiveNav(readTabFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = (next: NavKey) => {
    setActiveNav(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', next);
      window.history.pushState({}, '', url.toString());
    }
  };

  const { data: readiness } = useReadiness();
  const { data: aiConfig } = useAiConfig();
  const { data: batches = [] } = useBatches();
  const isAiReady = Boolean(aiConfig?.configured && aiConfig.lastStatus === 'READY');
  // Nói đúng lý do AI không chạy; hệ thống vẫn tự đọc bằng quy tắc nên không chặn việc nạp file
  const aiStatusLabel = !aiConfig?.configured
    ? 'Chưa có AI Key (hệ thống tự đọc bằng quy tắc)'
    : aiConfig.lastStatus === 'QUOTA_EXCEEDED'
      ? 'AI hết hạn mức (hệ thống tự đọc bằng quy tắc)'
      : aiConfig.lastStatus === 'AUTH_ERROR'
        ? 'AI Key không hợp lệ (hệ thống tự đọc bằng quy tắc)'
        : 'AI đang lỗi tạm thời (hệ thống tự đọc bằng quy tắc)';

  useEffect(() => {
    // Lỗi ở lại tới khi người dùng đóng
    if (!notice || notice.type === 'error') return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const pendingBatchesCount = batches.filter((b) => b.batch_status === 'PENDING_REVIEW').length;

  const navGroups: Array<{
    group: string;
    items: Array<{ id: NavKey; label: string; icon: typeof FileSpreadsheet; badge?: string | number }>;
  }> = [
    {
      group: 'Vận hành (Ops)',
      items: [
        {
          id: 'intake',
          label: 'Kiểm duyệt bảng giá',
          icon: FileSpreadsheet,
          badge: pendingBatchesCount > 0 ? pendingBatchesCount : undefined,
        },
        { id: 'skills', label: 'Skill đại lý', icon: BookOpen },
        { id: 'catalog', label: 'Phiên bản & Zone', icon: Globe },
      ],
    },
    {
      group: 'Kinh doanh (Sales)',
      items: [
        { id: 'compare', label: 'So sánh giá (P1)', icon: ArrowUpDown },
        { id: 'rates', label: 'Kho bảng giá P0', icon: Layers },
        { id: 'quote', label: 'Tính giá nhanh', icon: Calculator },
        { id: 'snapshots', label: 'Lịch sử báo giá', icon: History },
      ],
    },
    {
      group: 'Hệ thống & AI',
      items: [
        {
          id: 'ai-settings',
          label: 'Quản lý API Key (AI)',
          icon: KeyRound,
          badge: !isAiReady ? 'Thiếu Key' : undefined,
        },
      ],
    },
  ];

  const [navCollapsed, setNavCollapsed] = useState<boolean>(false);
  useEffect(() => {
    setNavCollapsed(window.localStorage.getItem('k33.nav') === 'collapsed');
  }, []);
  const toggleNav = () => {
    window.localStorage.setItem('k33.nav', navCollapsed ? 'open' : 'collapsed');
    setNavCollapsed(!navCollapsed);
  };

  const sidebarProps = {
    groups: navGroups,
    activeId: activeNav,
    onSelect: (id: NavKey) => {
      navigateTo(id);
      setMobileMenuOpen(false);
    },
    serverStatus: readiness
      ? { ok: true, text: `Máy chủ hoạt động (${readiness.batches_in_db} đợt)` }
      : { ok: false, text: 'Mất kết nối máy chủ' },
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-blue-600 focus:text-white focus:px-4 focus:py-2 focus:rounded-lg focus:text-xs focus:font-bold"
      >
        Chuyển tới nội dung chính
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex sticky top-0 h-screen print:hidden">
        <AppSidebar {...sidebarProps} collapsed={navCollapsed} onToggle={toggleNav} />
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden bg-slate-900/50 print:hidden">
          <AppSidebar {...sidebarProps} collapsed={false} />
          <Button variant="plain"
            type="button"
            aria-label="Đóng menu"
            className="flex-1"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Workspace Header */}
        <header className="bg-white border-b border-slate-200 px-4 py-2.5 sticky top-0 z-20 print:hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Button variant="secondary"
                type="button"
                aria-label="Mở menu điều hướng"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden"
              >
                <Menu className="w-5 h-5" />
              </Button>
              <div>
                <h1 className="text-lg md:text-xl font-extrabold text-slate-900 tracking-tight text-balance">
                  {NAV_META[activeNav].title}
                </h1>
                <p className="text-xs text-slate-500">{NAV_META[activeNav].subtitle}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button variant="secondary"
                type="button"
                onClick={() => setAiConfigOpen(true)}
              >
                {isAiReady ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    <span>AI Sẵn sàng</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                    <span>{aiStatusLabel}</span>
                  </>
                )}
              </Button>

              <Button variant="dark"
                type="button"
                onClick={() => setUploadOpen(true)}
                className="shrink-0"
              >
                <Plus className="w-4 h-4" />
                Nạp bảng giá mới
              </Button>
            </div>
          </div>
        </header>

        <main id="main-content" className="flex flex-1 flex-col gap-4 w-full min-w-0 p-4 print:p-0">
          <div className="print:hidden space-y-4 empty:hidden">
            <OfflineStatusBar />

            {/* Inline Notification Banner */}
            {notice && (
              <div
                role={notice.type === 'error' ? 'alert' : 'status'}
                className={`fixed bottom-4 left-4 z-[60] w-[min(28rem,calc(100vw-2rem))] shadow-lg p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-semibold ${
                  notice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : notice.type === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
              >
                <div className="flex items-center gap-2">
                  {notice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : notice.type === 'error' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  ) : (
                    <Info className="w-4 h-4 text-blue-600 shrink-0" />
                  )}
                  <span>{notice.message}</span>
                </div>
                <Button variant="icon"
                  type="button"
                  onClick={() => setNotice(null)}
                  aria-label="Đóng thông báo"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            )}

          </div>

          {/* Active Workspace */}
          {activeNav === 'intake' && (
            <IntakeGateTab
              selectedBatchId={selectedBatchId}
              onSelectBatch={setSelectedBatchId}
              onOpenUpload={() => setUploadOpen(true)}
              onOpenAiConfig={() => setAiConfigOpen(true)}
              onNotify={setNotice}
              onOpenRates={() => navigateTo('rates')}
              onOpenQuote={() => navigateTo('quote')}
            />
          )}
          {activeNav === 'skills' && <SkillsScreen onNotify={setNotice} />}
          {activeNav === 'catalog' && <CatalogAndZonesTab />}
          {activeNav === 'compare' && (
            <CompareQuotesTab
              onNotify={setNotice}
              onOpenSnapshot={(code) => {
                setPendingSnapCode(code);
                navigateTo('snapshots');
              }}
            />
          )}
          {activeNav === 'rates' && (
            <div className="space-y-4">
              <MandatoryFeesCard />
              <RatesMatrixTab
                onQuickQuote={(prefill) => {
                  setQuotePrefill(prefill);
                  navigateTo('quote');
                }}
              />
            </div>
          )}
          {activeNav === 'quote' && (
            <QuoteSimulatorTab
              onNotify={setNotice}
              prefill={quotePrefill}
              onConsumedPrefill={() => setQuotePrefill(null)}
            />
          )}
          {activeNav === 'snapshots' && (
            <QuoteSnapshotsTab
              initialSnapshotCode={pendingSnapCode}
              onConsumedInitialCode={() => setPendingSnapCode('')}
            />
          )}
          {activeNav === 'ai-settings' && (
            <AiSettingsTab
              onNotify={setNotice}
              onGoToIntake={() => navigateTo('intake')}
            />
          )}
        </main>
      </div>

      <UploadDrawer
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(batchId) => {
          setSelectedBatchId(batchId);
          navigateTo('intake');
        }}
        onOpenAiConfig={() => {
          setUploadOpen(false);
          navigateTo('ai-settings');
        }}
        onNotify={setNotice}
      />

      <AiConfigModal
        open={aiConfigOpen}
        onClose={() => setAiConfigOpen(false)}
        onNotify={setNotice}
      />
    </div>
  );
}
