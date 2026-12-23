import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { EnvironmentBanner } from './components/EnvironmentBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DesktopSidebarShell } from './components/DesktopSidebarShell';
import { ProductionMaintenanceScreen } from './components/ProductionMaintenanceScreen';
import { UserAccountGuard } from './components/UserAccountGuard';
import { IS_FIREBASE_CONFIGURED } from './config/firebase';
import { AuthProvider } from './contexts/AuthContext';
import { AdminAuthProvider } from './contexts/AdminAuthContext';
import { MessProvider } from './contexts/MessContext';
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
                    <EnvironmentBanner />
                    <MaintenanceBanner />
                    <Routes>
                      <Route path="/" element={<LandingPage />} />
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/areas" element={<AllAreasPage />} />
                      <Route path="/area/:slug" element={<AreaDiscoveryPage />} />
                      <Route path="/find-seat" element={<FeatureFlagGuard flag="seat"><ToLetSearchPage /></FeatureFlagGuard>} />
                      <Route path="/find-seat/:postId" element={<FeatureFlagGuard flag="seat"><ToLetSearchPage /></FeatureFlagGuard>} />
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
                <Route
                  path="/app/comparison"
                  element={
                    <UserAccountGuard>
                      <DesktopSidebarShell>
                        <ComparisonPage />
                      </DesktopSidebarShell>
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/settle-up"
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
