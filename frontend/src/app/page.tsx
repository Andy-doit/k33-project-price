'use client';

import { Button } from '@/components/ui';
import React, { useState, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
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
  MessageSquare,
  Loader2,
  LogOut,
  Users,
  Percent,
  ScrollText,
  Contact,
  FileText,
  Inbox,
} from 'lucide-react';
import { useAiConfig, useReadiness, useBatches } from '@/hooks/usePricingQueries';
import { OfflineStatusBar } from '@/components/features/OfflineStatusBar';
import { UploadDrawer } from '@/components/features/UploadDrawer';
import { UploadTray } from '@/components/features/UploadTray';
import { AppSidebar } from '@/components/blocks/AppSidebar';
import { AiConfigModal } from '@/components/blocks/AiConfigModal';
import type { QuotePrefill } from '@/components/features/QuoteSimulatorTab';
import { LoginScreen } from '@/components/features/LoginScreen';
import { NotificationBell } from '@/components/blocks/NotificationBell';
import { useQuoteRequests, type QuoteRequest } from '@/hooks/useQuoteRequests';
import { useMe, useLogout, type CurrentUser, type Role } from '@/hooks/useAuth';
import { useStickyHeaderVar } from '@/hooks/useStickyHeaderVar';
import type { ToastNotice } from '@/types/pricing';

// Mỗi màn chỉ tải khi được mở: lần đầu vào nhẹ hơn, Sales không phải tải các màn quản trị
const TabLoading = () => (
  <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
    Đang mở màn hình…
  </div>
);
const SkillsScreen = dynamic(() => import('@/components/features/SkillsScreen').then((m) => m.SkillsScreen), { loading: TabLoading });
const IntakeGateTab = dynamic(() => import('@/components/features/IntakeGateTab').then((m) => m.IntakeGateTab), { loading: TabLoading });
const RatesMatrixTab = dynamic(() => import('@/components/features/RatesMatrixTab').then((m) => m.RatesMatrixTab), { loading: TabLoading });
const CompareQuotesTab = dynamic(() => import('@/components/features/CompareQuotesTab').then((m) => m.CompareQuotesTab), { loading: TabLoading });
const QuoteSnapshotsTab = dynamic(() => import('@/components/features/QuoteSnapshotsTab').then((m) => m.QuoteSnapshotsTab), { loading: TabLoading });
const CatalogAndZonesTab = dynamic(() => import('@/components/features/CatalogAndZonesTab').then((m) => m.CatalogAndZonesTab), { loading: TabLoading });
const AiSettingsTab = dynamic(() => import('@/components/features/AiSettingsTab').then((m) => m.AiSettingsTab), { loading: TabLoading });
const AssistantTab = dynamic(() => import('@/components/features/assistant/AssistantTab').then((m) => m.AssistantTab), { loading: TabLoading });
const MandatoryFeesCard = dynamic(() => import('@/components/blocks/MandatoryFeesCard').then((m) => m.MandatoryFeesCard), { loading: TabLoading });
const UsersScreen = dynamic(() => import('@/components/features/admin/UsersScreen').then((m) => m.UsersScreen), { loading: TabLoading });
const CustomersScreen = dynamic(() => import('@/components/features/CustomersScreen').then((m) => m.CustomersScreen), { loading: TabLoading });
const PoliciesScreen = dynamic(() => import('@/components/features/admin/PoliciesScreen').then((m) => m.PoliciesScreen), { loading: TabLoading });
const QuoteDocumentScreen = dynamic(() => import('@/components/features/admin/QuoteDocumentScreen').then((m) => m.QuoteDocumentScreen), { loading: TabLoading });
const RequestsScreen = dynamic(() => import('@/components/features/RequestsScreen').then((m) => m.RequestsScreen), { loading: TabLoading });
const CustomerPortal = dynamic(() => import('@/components/features/CustomerPortal').then((m) => m.CustomerPortal), { loading: TabLoading });
const ChangePasswordDialog = dynamic(() => import('@/components/features/admin/ChangePasswordDialog').then((m) => m.ChangePasswordDialog));
const AuditScreen = dynamic(() => import('@/components/features/admin/AuditScreen').then((m) => m.AuditScreen), { loading: TabLoading });
const QuoteSimulatorTab = dynamic(() => import('@/components/features/QuoteSimulatorTab').then((m) => m.QuoteSimulatorTab), { loading: TabLoading });

type NavKey = 'assistant' | 'intake' | 'skills' | 'catalog' | 'compare' | 'rates' | 'quote' | 'snapshots' | 'requests' | 'customers' | 'ai-settings' | 'users' | 'policies' | 'quote-doc' | 'audit';

const NAV_META: Record<NavKey, { title: string; subtitle: string }> = {
  assistant: {
    title: 'Trợ Lý Bảng Giá',
    subtitle: 'Thả file của đại lý, trả lời vài câu hỏi rồi duyệt. Chỗ phức tạp mở màn chi tiết.',
  },
  intake: {
    title: 'Kiểm Duyệt Bảng Giá',
    subtitle: 'Kiểm tra giá đọc từ file của nhà cung cấp trước khi dùng để báo giá.',
  },
  skills: {
    title: 'Ghi Nhớ Theo Đại Lý',
    subtitle: 'Câu trả lời đã duyệt của từng đại lý, dùng để điền sẵn cho file sau.',
  },
  catalog: {
    title: 'Phiên Bản & Vùng Giá',
    subtitle: 'Lịch sử các bản bảng giá của đại lý và tra nước nào thuộc vùng (zone) giá nào.',
  },
  rates: {
    title: 'Bảng Giá Đang Dùng',
    subtitle: 'Đơn giá trọn gói (gồm PPXD + VAT) của các bảng giá đang áp dụng, theo tuyến và mức cân.',
  },
  compare: {
    title: 'So Sánh Giá',
    subtitle: 'Tìm tuyến rẻ nhất giữa các hãng theo nước nhận và copy báo giá gửi khách.',
  },
  quote: {
    title: 'Tính Giá Nhanh',
    subtitle: 'Tính chi tiết một dịch vụ: giá mua, giá vốn trọn gói và giá bán, rồi lưu phiếu báo giá.',
  },
  snapshots: {
    title: 'Lịch Sử Báo Giá',
    subtitle: 'Tra cứu lại các phiếu báo giá đã phát hành và in/xuất PDF gửi khách.',
  },
  requests: {
    title: 'Yêu Cầu Báo Giá',
    subtitle: 'Yêu cầu khách gửi từ cổng khách; báo giá xong phiếu hiện ở cổng của khách.',
  },
  customers: {
    title: 'Khách Hàng',
    subtitle: 'Khách và Sales phụ trách; chọn khách khi so sánh giá để áp đúng mức lời.',
  },
  'ai-settings': {
    title: 'Cài Đặt AI',
    subtitle: 'Chọn AI đọc bảng giá và nhập API Key.',
  },
  users: {
    title: 'Người Dùng',
    subtitle: 'Tài khoản, vai trò và ai được xem giá vốn.',
  },
  policies: {
    title: 'Mức Lời',
    subtitle: 'Mức lời mặc định, theo tuyến và theo khách; Sales không xem giá vốn thì không báo được thấp hơn mức áp cho khách đó.',
  },
  'quote-doc': {
    title: 'Mẫu Phiếu Báo Giá',
    subtitle: 'Logo, thông tin công ty và điều khoản in trên mọi phiếu báo giá.',
  },
  audit: {
    title: 'Nhật Ký Thao Tác',
    subtitle: 'Ai đã làm gì, lúc nào.',
  },
};

/** Màn của Sales: không hiện trạng thái AI và nút nạp bảng giá (việc của Ops) ở đầu trang */
const SALES_NAVS: readonly NavKey[] = ['compare', 'rates', 'quote', 'snapshots', 'requests', 'customers'];

const VALID_NAVS: readonly NavKey[] = [
  'assistant',
  'intake',
  'skills',
  'catalog',
  'rates',
  'compare',
  'quote',
  'snapshots',
  'requests',
  'customers',
  'ai-settings',
  'users',
  'policies',
  'quote-doc',
  'audit',
];

/** Màn chỉ Quản trị dùng */
const ADMIN_ONLY: readonly NavKey[] = ['ai-settings', 'users', 'policies', 'quote-doc', 'audit'];

/** Màn mỗi vai trò được mở. Máy chủ vẫn tự chặn API theo vai trò; đây chỉ để không hiện màn bấm vào là lỗi. */
const NAVS_BY_ROLE: Record<Role, readonly NavKey[]> = {
  ADMIN: VALID_NAVS,
  OPS: VALID_NAVS.filter((n) => !ADMIN_ONLY.includes(n)),
  SALES: SALES_NAVS,
  CUSTOMER: [],
};

/** Sales chưa được xem giá vốn: chỉ so sánh giá bán và xem phiếu; hai màn còn lại là công cụ soi giá vốn */
const SALES_WITHOUT_COST: readonly NavKey[] = ['compare', 'snapshots', 'requests', 'customers'];

const navsFor = (me: CurrentUser): readonly NavKey[] =>
  me.role === 'SALES' && !me.sees_cost ? SALES_WITHOUT_COST : NAVS_BY_ROLE[me.role];

function readTabFromUrl(allowed: readonly NavKey[]): NavKey {
  const fallback = allowed[0] ?? 'compare';
  if (typeof window === 'undefined') return fallback;
  const param = new URLSearchParams(window.location.search).get('tab');
  return allowed.includes(param as NavKey) ? (param as NavKey) : fallback;
}

export default function Home() {
  const { data: me, isLoading, isError, failureCount, refetch } = useMe();
  const logout = useLogout();
  // Đã từng vào được rồi mới mất phiên thì nói rõ là phiên hết, không chỉ hiện màn đăng nhập trống
  const wasSignedIn = useRef(false);
  if (me) wasSignedIn.current = true;
  // Tự bấm đăng xuất thì không phải "phiên hết"; đăng nhập lại thì quên lần đăng xuất đó
  const leftOnPurpose = logout.isPending || logout.isSuccess;
  useEffect(() => {
    if (me && logout.isSuccess) logout.reset();
  }, [me, logout]);

  // Đã hỏi hỏng một lần thì giữ câu báo trong lúc tự thử lại (lượt thử mới của truy vấn chưa có dữ liệu về lại "đang tải")
  const unreachable = useRef(false);
  if (isError || failureCount > 0) unreachable.current = true;
  if (me !== undefined) unreachable.current = false;

  if (isLoading && !unreachable.current) {
    return (
      <main className="flex min-h-dvh items-center justify-center gap-2 text-sm text-slate-500" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Đang kết nối máy chủ…
      </main>
    );
  }
  if (isError || (isLoading && unreachable.current)) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-4 text-center text-sm text-slate-600" role="alert">
        <AlertTriangle className="h-5 w-5 text-rose-600" aria-hidden="true" />
        <p>Chưa kết nối được máy chủ. Có thể máy chủ đang khởi động lại sau khi cập nhật; trang tự thử lại vài giây một lần.</p>
        <Button variant="secondary" type="button" onClick={() => void refetch()}>
          Thử lại ngay
        </Button>
      </main>
    );
  }
  if (!me) return <LoginScreen expired={wasSignedIn.current && !leftOnPurpose} />;
  if (me.role === 'CUSTOMER') return <CustomerPortal me={me} onLogout={() => logout.mutate()} />;
  if (navsFor(me).length === 0) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-4 text-center text-sm text-slate-600">
        <p>
          Tài khoản <strong>{me.display_name}</strong> ({me.role_label}) chưa có màn hình nào để dùng.
        </p>
        <Button variant="secondary" type="button" onClick={() => logout.mutate()}>
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Đăng xuất
        </Button>
      </main>
    );
  }
  return <Workspace me={me} onLogout={() => logout.mutate()} />;
}

function Workspace({ me, onLogout }: { me: CurrentUser; onLogout: () => void }) {
  const allowedNavs = navsFor(me);
  const editsPrices = me.role === 'ADMIN' || me.role === 'OPS';
  const managesAi = me.role === 'ADMIN';
  const [activeNav, setActiveNav] = useState<NavKey>(allowedNavs[0]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [pendingSnapCode, setPendingSnapCode] = useState<string>('');
  const [pendingSnapCustomer, setPendingSnapCustomer] = useState<string>('');
  const [quotingRequest, setQuotingRequest] = useState<QuoteRequest | null>(null);
  const { data: openRequestRows = [] } = useQuoteRequests('OPEN', allowedNavs.includes('requests'));
  const openRequests = openRequestRows.length;
  const [quotePrefill, setQuotePrefill] = useState<QuotePrefill | null>(null);
  const [uploadOpen, setUploadOpen] = useState<boolean>(false);
  const [aiConfigOpen, setAiConfigOpen] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [notice, setNotice] = useState<ToastNotice | null>(null);
  const [passwordOpen, setPasswordOpen] = useState<boolean>(false);
  const headerRef = useStickyHeaderVar();

  useEffect(() => {
    setActiveNav(readTabFromUrl(allowedNavs));
    const onPopState = () => setActiveNav(readTabFromUrl(allowedNavs));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [allowedNavs]);

  const navigateTo = (next: NavKey) => {
    if (!allowedNavs.includes(next)) return;
    setActiveNav(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', next);
      window.history.pushState({}, '', url.toString());
    }
  };

  const { data: readiness, isError: readinessFailed } = useReadiness();
  const { data: aiConfig, isError: aiConfigFailed } = useAiConfig();
  const { data: batches = [] } = useBatches(me.sees_cost);
  const isAiReady = Boolean(aiConfig?.configured && aiConfig.lastStatus === 'READY');
  // Nói đúng lý do AI không chạy; hệ thống vẫn tự đọc bằng quy tắc nên không chặn việc nạp file
  // Chưa nhận được trả lời (đang tải, máy chủ đang bận đọc file) thì chưa kết luận gì về AI
  const aiStatusLabel = !aiConfig
    ? aiConfigFailed
      ? 'Chưa kiểm tra được AI (máy chủ chưa trả lời)'
      : 'Đang kiểm tra AI…'
    : aiConfig.enabled === false
    ? 'AI đang tắt (hệ thống tự đọc bằng quy tắc)'
    : !aiConfig.configured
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
    foldable?: boolean;
    items: Array<{ id: NavKey; label: string; icon: typeof FileSpreadsheet; badge?: string | number; badgeTone?: 'count' | 'warn' }>;
  }> = [
    {
      group: 'Vận hành',
      items: [
        {
          id: 'assistant',
          label: 'Trợ lý bảng giá',
          icon: MessageSquare,
          badge: pendingBatchesCount > 0 ? pendingBatchesCount : undefined,
        },
        {
          id: 'intake',
          label: 'Kiểm duyệt (chi tiết)',
          icon: FileSpreadsheet,
        },
        { id: 'skills', label: 'Ghi nhớ theo đại lý', icon: BookOpen },
        { id: 'catalog', label: 'Phiên bản & vùng giá', icon: Globe },
      ],
    },
    {
      group: 'Kinh doanh',
      items: [
        { id: 'compare', label: 'So sánh giá', icon: ArrowUpDown },
        { id: 'rates', label: 'Bảng giá đang dùng', icon: Layers },
        { id: 'quote', label: 'Tính giá nhanh', icon: Calculator },
        { id: 'snapshots', label: 'Lịch sử báo giá', icon: History },
        { id: 'requests', label: 'Yêu cầu báo giá', icon: Inbox, badge: openRequests > 0 ? openRequests : undefined },
        { id: 'customers', label: 'Khách hàng', icon: Contact },
      ],
    },
    {
      group: 'Quản trị',
      foldable: true,
      items: [
        {
          id: 'ai-settings',
          label: 'Cài đặt AI',
          icon: KeyRound,
          badge: aiConfig && aiConfig.enabled !== false && !aiConfig.configured ? 'Thiếu Key' : undefined,
          badgeTone: 'warn',
        },
        { id: 'users', label: 'Người dùng', icon: Users },
        { id: 'policies', label: 'Mức lời', icon: Percent },
        { id: 'quote-doc', label: 'Mẫu phiếu báo giá', icon: FileText },
        { id: 'audit', label: 'Nhật ký', icon: ScrollText },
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

  const openAiConfig = () => {
    if (managesAi) setAiConfigOpen(true);
    else setNotice({ type: 'info', message: 'Chỉ Quản trị đổi được cài đặt AI và API Key.' });
  };

  const sidebarProps = {
    groups: navGroups
      .map((g) => ({ ...g, items: g.items.filter((item) => allowedNavs.includes(item.id)) }))
      .filter((g) => g.items.length > 0),
    account: { name: me.display_name, role: me.role_label, onLogout, onChangePassword: () => setPasswordOpen(true) },
    activeId: activeNav,
    onSelect: (id: NavKey) => {
      navigateTo(id);
      setMobileMenuOpen(false);
    },
    // Chỉ báo mất kết nối khi đã thử lại mà vẫn lỗi; đang tải lần đầu thì nói là đang kết nối
    serverStatus: readiness
      ? { ok: true, text: readiness.batches_in_db === undefined ? 'Máy chủ hoạt động' : `Máy chủ hoạt động (${readiness.batches_in_db} đợt)` }
      : readinessFailed
        ? { ok: false, text: 'Mất kết nối máy chủ' }
        : { ok: true, pending: true, text: 'Đang kết nối máy chủ…' },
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
        {/* Top Workspace Header: trên điện thoại cao ~200 px (các nút xuống dòng) nên cuộn đi theo trang, từ sm mới dính trên cùng */}
        <header ref={headerRef} className="bg-white border-b border-slate-200 px-4 py-2.5 sm:sticky sm:top-0 z-20 print:hidden">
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

            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <NotificationBell
                username={me.username}
                onOpenItem={(n) => {
                  if (n.batch_id && n.nav === 'assistant') setSelectedBatchId(n.batch_id);
                  navigateTo(n.nav);
                }}
              />
            {editsPrices && !SALES_NAVS.includes(activeNav) && (
            <>
              <Button variant="secondary"
                type="button"
                className="max-w-full"
                title={isAiReady ? 'AI Sẵn sàng' : aiStatusLabel}
                onClick={openAiConfig}
              >
                {isAiReady ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    <span>AI Sẵn sàng</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                    <span className="min-w-0 truncate">{aiStatusLabel}</span>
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
            </>
            )}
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
                <div className="flex min-w-0 items-center gap-2">
                  {notice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : notice.type === 'error' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  ) : (
                    <Info className="w-4 h-4 text-blue-600 shrink-0" />
                  )}
                  <span className="min-w-0 [overflow-wrap:anywhere]">{notice.message}</span>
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
          {activeNav === 'assistant' && (
            <AssistantTab
              selectedBatchId={selectedBatchId}
              onSelectBatch={setSelectedBatchId}
              onOpenDetail={(batchId) => {
                setSelectedBatchId(batchId);
                navigateTo('intake');
              }}
              onOpenRates={() => navigateTo('rates')}
              onNotify={setNotice}
            />
          )}
          {activeNav === 'intake' && (
            <IntakeGateTab
              selectedBatchId={selectedBatchId}
              onSelectBatch={setSelectedBatchId}
              onOpenUpload={() => setUploadOpen(true)}
              onOpenAiConfig={openAiConfig}
              onNotify={setNotice}
              onOpenRates={() => navigateTo('rates')}
              onOpenQuote={() => navigateTo('quote')}
              onOpenAssistant={() => navigateTo('assistant')}
            />
          )}
          {activeNav === 'skills' && <SkillsScreen onNotify={setNotice} />}
          {activeNav === 'catalog' && <CatalogAndZonesTab />}
          {activeNav === 'compare' && (
            <CompareQuotesTab
              key={quotingRequest?.id ?? 'free'}
              fromRequest={quotingRequest}
              onLeaveRequest={() => setQuotingRequest(null)}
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
              initialCustomerId={pendingSnapCustomer}
              onConsumedInitialCustomer={() => setPendingSnapCustomer('')}
            />
          )}
          {activeNav === 'ai-settings' && (
            <AiSettingsTab onNotify={setNotice} />
          )}
          {activeNav === 'customers' && (
            <CustomersScreen
              onNotify={setNotice}
              onOpenQuotes={(customerId) => {
                setPendingSnapCustomer(customerId);
                navigateTo('snapshots');
              }}
            />
          )}
          {activeNav === 'quote-doc' && <QuoteDocumentScreen onNotify={setNotice} />}
          {activeNav === 'requests' && (
            <RequestsScreen
              onNotify={setNotice}
              onQuote={(r) => {
                setQuotingRequest(r);
                navigateTo('compare');
              }}
              onOpenSnapshot={(code) => {
                setPendingSnapCode(code);
                navigateTo('snapshots');
              }}
            />
          )}
          {activeNav === 'users' && <UsersScreen onNotify={setNotice} />}
          {activeNav === 'policies' && <PoliciesScreen onNotify={setNotice} />}
          {activeNav === 'audit' && <AuditScreen />}
        </main>
      </div>

      {editsPrices && (
      <>
      <UploadDrawer
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(batchId) => {
          setSelectedBatchId(batchId);
          // Đang ở trợ lý thì mở hội thoại của file đó, không chuyển màn
          if (activeNav !== 'assistant') navigateTo('intake');
        }}
        onOpenAiConfig={() => {
          setUploadOpen(false);
          if (managesAi) navigateTo('ai-settings');
          else openAiConfig();
        }}
        onNotify={setNotice}
        canManageAi={managesAi}
      />

      <UploadTray
        onOpen={(batchId) => {
          setSelectedBatchId(batchId);
          navigateTo('assistant');
        }}
        onNotify={setNotice}
      />

      </>
      )}

      {passwordOpen && <ChangePasswordDialog onClose={() => setPasswordOpen(false)} onNotify={setNotice} />}

      {managesAi && (
        <AiConfigModal
          open={aiConfigOpen}
          onClose={() => setAiConfigOpen(false)}
          onNotify={setNotice}
        />
      )}
    </div>
  );
}
