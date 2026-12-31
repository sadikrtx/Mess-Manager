import { useEffect, useLayoutEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { EnvironmentBanner } from './components/EnvironmentBanner';
import { DemoRouteBridge } from './components/demo/DemoRouteBridge';
import { DemoTopBar } from './components/demo/DemoTopBar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DesktopSidebarShell } from './components/DesktopSidebarShell';
import { ProductionMaintenanceScreen } from './components/ProductionMaintenanceScreen';
import { UserAccountGuard } from './components/UserAccountGuard';
import { IS_FIREBASE_CONFIGURED } from './config/firebase';
import { IS_TEST_ENV } from './lib/env';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AdminAuthProvider } from './contexts/AdminAuthContext';
import { MessProvider, useMess } from './contexts/MessContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { OfflineSyncProvider } from './contexts/OfflineSyncContext';
import { PreferencesProvider } from './contexts/PreferencesContext';
import { MaintenanceBanner } from './components/MaintenanceBanner';
import { FeatureFlagGuard } from './components/FeatureDisabledScreen';
import { SystemConfigProvider } from './contexts/SystemConfigContext';
import { SeoConfigProvider } from './contexts/SeoConfigContext';
import { ToastProvider } from './contexts/ToastContext';
import { AddOfflineMemberPage } from './pages/AddOfflineMemberPage';
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminShellPage } from './pages/admin/AdminShellPage';
import { AdminViewAsPage } from './pages/admin/AdminViewAsPage';
import { AgreementsPage } from './pages/AgreementsPage';
import { AllAreasPage } from './pages/AllAreasPage';
import { AppShellPage } from './pages/AppShellPage';
import { AreaDiscoveryPage } from './pages/AreaDiscoveryPage';
import { LegalPage } from './pages/LegalPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { BazarBookingPage } from './pages/BazarBookingPage';
import { BazarSettingsPage } from './pages/BazarSettingsPage';
import { ComparisonPage } from './pages/ComparisonPage';
import { ComplaintsPage } from './pages/ComplaintsPage';
import { CreateMessPage } from './pages/CreateMessPage';
import { DepositsPage } from './pages/DepositsPage';
import { DutyRosterPage } from './pages/DutyRosterPage';
import { EmergencyPage } from './pages/EmergencyPage';
import { FeedPage } from './pages/FeedPage';
import { FixedCostsPage } from './pages/FixedCostsPage';
import { HistoryPage } from './pages/HistoryPage';
import { InventoryPage } from './pages/InventoryPage';
import { JoinMessPage } from './pages/JoinMessPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { ManageToLetPage } from './pages/ManageToLetPage';
import { MealMonthPage } from './pages/MealMonthPage';
import { MealSettingsPage } from './pages/MealSettingsPage';
import { MeetingsPage } from './pages/MeetingsPage';
import { MemberDetailPage } from './pages/MemberDetailPage';
import { MembersPage } from './pages/MembersPage';
import { MenuPlannerPage } from './pages/MenuPlannerPage';
import { MessChatPage } from './pages/MessChatPage';
import { MyDashboardPage } from './pages/MyDashboardPage';
import { NoticesPage } from './pages/NoticesPage';
import { PastMessArchivePage } from './pages/PastMessArchivePage';
import { PersonalHistoryPage } from './pages/PersonalHistoryPage';
import { PollsPage } from './pages/PollsPage';
import { ReportPage } from './pages/ReportPage';
import { RoomsPage } from './pages/RoomsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SettleUpPage } from './pages/SettleUpPage';
import { ShoppingListPage } from './pages/ShoppingListPage';
import { ToLetSearchPage } from './pages/ToLetSearchPage';
import { UtilityMetersPage } from './pages/UtilityMetersPage';
import { CookSalaryPage } from './pages/CookSalaryPage';
import { WaterWifiKeysPage } from './pages/WaterWifiKeysPage';
import { PriceComparePage } from './pages/PriceComparePage';
import { CalendarPage } from './pages/CalendarPage';
import { VisitorLogPage } from './pages/VisitorLogPage';

import { stripMessParam } from './lib/cleanUrl';
import { consumeFeedScrollPosition } from './components/feed/modalUtils';
import { PostDetailPage } from './pages/PostDetailPage';

function ScrollToTop() {
  const { pathname, search } = useLocation();
  const navigationType = useNavigationType();
  useLayoutEffect(() => {
    const routeKey = `${pathname}${search || ''}`;
    if (navigationType === 'POP') {
      const savedY = consumeFeedScrollPosition(routeKey);
      if (savedY !== null) {
        const restore = () => {
          try {
            window.scrollTo({ top: savedY, left: 0, behavior: 'instant' as ScrollBehavior });
          } catch {
            window.scrollTo(0, savedY);
          }
        };
        restore();
        const t1 = window.setTimeout(restore, 80);
        const t2 = window.setTimeout(restore, 260);
        return () => {
          window.clearTimeout(t1);
          window.clearTimeout(t2);
        };
      }
      return;
    }

    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const raf = window.requestAnimationFrame(() => {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      } catch {
        window.scrollTo(0, 0);
      }
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [pathname, search, navigationType]);
  return null;
}

/**
 * Strips legacy `?mess=<id>` from the browser address bar once MessContext has
 * settled so old bookmarks still select the mess first, while normal navigation
 * always keeps clean URLs.
 */
function CleanUrlSync() {
  const location = useLocation();
  const navigate = useNavigate();
  const { authReady } = useAuth();
  const { messes, messesLoading, selectedMess, selectMess } = useMess();

  useEffect(() => {
    if (!location.search || !location.search.includes('mess=')) return;
    if (!authReady || messesLoading) return;

    const params = new URLSearchParams(location.search);
    const urlMessId = params.get('mess');
    if (urlMessId && urlMessId !== selectedMess?.id) {
      const target = messes.find((m) => m.id === urlMessId);
      if (target && target.myStatus === 'active' && !target.closed) {
        void selectMess(urlMessId);
      }
    }

    const cleaned = stripMessParam(`${location.pathname}${location.search}${location.hash}`);
    if (cleaned !== `${location.pathname}${location.search}${location.hash}`) {
      navigate(cleaned, { replace: true });
    }
  }, [authReady, messesLoading, messes, selectedMess?.id, selectMess, location.pathname, location.search, location.hash, navigate]);

  // Keep canonical tag pointing to clean pathname (no query strings / no ?mess=).
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const isPublicRoute =
      location.pathname === '/' ||
      location.pathname === '/areas' ||
      location.pathname.startsWith('/area/') ||
      location.pathname === '/find-seat' ||
      location.pathname.startsWith('/find-seat/') ||
      location.pathname === '/privacy' ||
      location.pathname === '/terms';
    if (!isPublicRoute) return;
    const canonicalHref = `${window.location.origin.replace(/\/+$/, '')}${location.pathname}`;
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', canonicalHref);
  }, [location.pathname]);

  return null;
}

function GaPageViewTracker() {
  const location = useLocation();
  const isFirstRender = useRef(true);

  useEffect(() => {
    // Initial load page_view is already sent by gtag('config', 'G-3DPS8VX38Y') in index.html.
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (IS_TEST_ENV || typeof window === 'undefined') return;
    if (location.pathname === '/demo' || location.pathname.startsWith('/demo/')) return;
    const gtagFn = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
    if (typeof gtagFn === 'function') {
      gtagFn('event', 'page_view', { page_path: location.pathname });
    }
  }, [location.pathname]);

  return null;
}

function LegacyFeedRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/app/feed${search || ''}`} replace />;
}

export default function App() {
  if (!IS_FIREBASE_CONFIGURED) {
    return <ProductionMaintenanceScreen />;
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <ToastProvider>
          <PreferencesProvider>
            <SeoConfigProvider>
            <SystemConfigProvider>
            <MessProvider>
              <OfflineSyncProvider>
                <NotificationProvider>
                  <BrowserRouter>
                    <ScrollToTop />
                    <CleanUrlSync />
                    <GaPageViewTracker />
                    <EnvironmentBanner />
                    <DemoTopBar />
                    <DemoRouteBridge />
                    <MaintenanceBanner />
                    <Routes>
                      <Route path="/" element={<LandingPage />} />
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/areas" element={<AllAreasPage />} />
                      <Route path="/area/:slug" element={<AreaDiscoveryPage />} />
                      <Route path="/find-seat" element={<FeatureFlagGuard flag="seat"><ToLetSearchPage /></FeatureFlagGuard>} />
                      <Route path="/find-seat/:postId" element={<FeatureFlagGuard flag="seat"><ToLetSearchPage /></FeatureFlagGuard>} />
                      <Route path="/post/:postId" element={<PostDetailPage />} />
                      <Route path="/feed" element={<LegacyFeedRedirect />} />
                      <Route path="/privacy" element={<LegalPage kind="privacy" />} />
                      <Route path="/terms" element={<LegalPage kind="terms" />} />
                <Route
                  path="/join/:code"
                  element={
                    <UserAccountGuard>
                      <JoinMessPage mode="link" />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/create-mess"
                  element={
                    <UserAccountGuard>
                      <CreateMessPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/join"
                  element={
                    <UserAccountGuard>
                      <JoinMessPage mode="manual" />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/agreements"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <AgreementsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/members"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <MembersPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/members/add"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <AddOfflineMemberPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/members/:memberId"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <MemberDetailPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/rooms"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <RoomsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/meals/month"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <MealMonthPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/meal-settings"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <MealSettingsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/shopping-list"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <ShoppingListPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/bazar-booking"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <BazarBookingPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/bazar-settings"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <BazarSettingsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/deposits"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <DepositsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/fixed-costs"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <FixedCostsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/utility-meters"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <UtilityMetersPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/cook-salary"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <CookSalaryPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/water-wifi-keys"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <WaterWifiKeysPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/price-compare"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <PriceComparePage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/calendar"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <CalendarPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/history"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <HistoryPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/report"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <ReportPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/notices"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <NoticesPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/duty"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <DutyRosterPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/settings"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <SettingsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/my"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <MyDashboardPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/chat"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <FeatureFlagGuard flag="chat">
                          <MessChatPage />
                        </FeatureFlagGuard>
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/polls"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <FeatureFlagGuard flag="poll">
                          <PollsPage />
                        </FeatureFlagGuard>
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/meetings"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <MeetingsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route path="/app/home" element={<Navigate to="/app" replace />} />
                <Route path="/app/meals" element={<Navigate to="/app/meal" replace />} />
                <Route path="/app/comparison" element={<Navigate to="/app/compare" replace />} />
                <Route path="/app/settle-up" element={<Navigate to="/app/settle" replace />} />
                <Route
                  path="/app/compare"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <ComparisonPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/settle"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <SettleUpPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/menu"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <MenuPlannerPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/inventory"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <InventoryPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/complaints"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <ComplaintsPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/emergency"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <EmergencyPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/visitor-log"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <VisitorLogPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/to-let"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <FeatureFlagGuard flag="seat">
                          <ManageToLetPage />
                        </FeatureFlagGuard>
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/archive/:messId"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <PastMessArchivePage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/my-history"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <PersonalHistoryPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/feed"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <FeatureFlagGuard flag="feed">
                          <FeedPage />
                        </FeatureFlagGuard>
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <AppShellPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/:tab"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <AppShellPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />

                {/* Isolated Public Client-Only Demo Routes (Zero Auth, Zero Firestore Writes) */}
                <Route path="/demo/home" element={<Navigate to="/demo" replace />} />
                <Route path="/demo/meals" element={<Navigate to="/demo/meal" replace />} />
                <Route path="/demo/comparison" element={<Navigate to="/demo/compare" replace />} />
                <Route path="/demo/settle-up" element={<Navigate to="/demo/settle" replace />} />
                <Route path="/demo/agreements" element={<DesktopSidebarShell><AgreementsPage /></DesktopSidebarShell>} />
                <Route path="/demo/members" element={<DesktopSidebarShell><MembersPage /></DesktopSidebarShell>} />
                <Route path="/demo/members/add" element={<DesktopSidebarShell><AddOfflineMemberPage /></DesktopSidebarShell>} />
                <Route path="/demo/members/:memberId" element={<DesktopSidebarShell><MemberDetailPage /></DesktopSidebarShell>} />
                <Route path="/demo/rooms" element={<DesktopSidebarShell><RoomsPage /></DesktopSidebarShell>} />
                <Route path="/demo/meals/month" element={<DesktopSidebarShell><MealMonthPage /></DesktopSidebarShell>} />
                <Route path="/demo/meal-settings" element={<DesktopSidebarShell><MealSettingsPage /></DesktopSidebarShell>} />
                <Route path="/demo/shopping-list" element={<DesktopSidebarShell><ShoppingListPage /></DesktopSidebarShell>} />
                <Route path="/demo/bazar-booking" element={<DesktopSidebarShell><BazarBookingPage /></DesktopSidebarShell>} />
                <Route path="/demo/bazar-settings" element={<DesktopSidebarShell><BazarSettingsPage /></DesktopSidebarShell>} />
                <Route path="/demo/deposits" element={<DesktopSidebarShell><DepositsPage /></DesktopSidebarShell>} />
                <Route path="/demo/fixed-costs" element={<DesktopSidebarShell><FixedCostsPage /></DesktopSidebarShell>} />
                <Route path="/demo/utility-meters" element={<DesktopSidebarShell><UtilityMetersPage /></DesktopSidebarShell>} />
                <Route path="/demo/cook-salary" element={<DesktopSidebarShell><CookSalaryPage /></DesktopSidebarShell>} />
                <Route path="/demo/water-wifi-keys" element={<DesktopSidebarShell><WaterWifiKeysPage /></DesktopSidebarShell>} />
                <Route path="/demo/price-compare" element={<DesktopSidebarShell><PriceComparePage /></DesktopSidebarShell>} />
                <Route path="/demo/calendar" element={<DesktopSidebarShell><CalendarPage /></DesktopSidebarShell>} />
                <Route path="/demo/history" element={<DesktopSidebarShell><HistoryPage /></DesktopSidebarShell>} />
                <Route path="/demo/report" element={<DesktopSidebarShell><ReportPage /></DesktopSidebarShell>} />
                <Route path="/demo/notices" element={<DesktopSidebarShell><NoticesPage /></DesktopSidebarShell>} />
                <Route path="/demo/duty" element={<DesktopSidebarShell><DutyRosterPage /></DesktopSidebarShell>} />
                <Route path="/demo/settings" element={<DesktopSidebarShell><SettingsPage /></DesktopSidebarShell>} />
                <Route path="/demo/my" element={<DesktopSidebarShell><MyDashboardPage /></DesktopSidebarShell>} />
                <Route path="/demo/chat" element={<DesktopSidebarShell><MessChatPage /></DesktopSidebarShell>} />
                <Route path="/demo/polls" element={<DesktopSidebarShell><PollsPage /></DesktopSidebarShell>} />
                <Route path="/demo/meetings" element={<DesktopSidebarShell><MeetingsPage /></DesktopSidebarShell>} />
                <Route path="/demo/compare" element={<DesktopSidebarShell><ComparisonPage /></DesktopSidebarShell>} />
                <Route path="/demo/settle" element={<DesktopSidebarShell><SettleUpPage /></DesktopSidebarShell>} />
                <Route path="/demo/menu" element={<DesktopSidebarShell><MenuPlannerPage /></DesktopSidebarShell>} />
                <Route path="/demo/inventory" element={<DesktopSidebarShell><InventoryPage /></DesktopSidebarShell>} />
                <Route path="/demo/complaints" element={<DesktopSidebarShell><ComplaintsPage /></DesktopSidebarShell>} />
                <Route path="/demo/emergency" element={<DesktopSidebarShell><EmergencyPage /></DesktopSidebarShell>} />
                <Route path="/demo/visitor-log" element={<DesktopSidebarShell><VisitorLogPage /></DesktopSidebarShell>} />
                <Route path="/demo/my-history" element={<DesktopSidebarShell><PersonalHistoryPage /></DesktopSidebarShell>} />
                <Route path="/demo" element={<DesktopSidebarShell><AppShellPage /></DesktopSidebarShell>} />
                <Route path="/demo/:tab" element={<DesktopSidebarShell><AppShellPage /></DesktopSidebarShell>} />

                {/* Isolated Super Admin Routes */}
                <Route
                  path="/admin/login"
                  element={
                    <AdminAuthProvider>
                      <AdminLoginPage />
                    </AdminAuthProvider>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <AdminAuthProvider>
                      <AdminShellPage />
                    </AdminAuthProvider>
                  }
                />
                <Route
                  path="/admin/view-as/:messId/:role"
                  element={
                    <AdminAuthProvider>
                      <AdminViewAsPage />
                    </AdminAuthProvider>
                  }
                />
                <Route path="/admin/dashboard" element={<Navigate to="/admin" replace />} />
                <Route
                  path="/admin/:tab"
                  element={
                    <AdminAuthProvider>
                      <AdminShellPage />
                    </AdminAuthProvider>
                  }
                />

                <Route path="*" element={<NotFoundPage />} />
                    </Routes>
                  </BrowserRouter>
                </NotificationProvider>
              </OfflineSyncProvider>
            </MessProvider>
            </SystemConfigProvider>
            </SeoConfigProvider>
          </PreferencesProvider>
        </ToastProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
