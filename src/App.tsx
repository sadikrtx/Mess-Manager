import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { EnvironmentBanner } from './components/EnvironmentBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProductionMaintenanceScreen } from './components/ProductionMaintenanceScreen';
import { UserAccountGuard } from './components/UserAccountGuard';
import { IS_FIREBASE_CONFIGURED } from './config/firebase';
import { AuthProvider } from './contexts/AuthContext';
import { AdminAuthProvider } from './contexts/AdminAuthContext';
import { MessProvider } from './contexts/MessContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { OfflineSyncProvider } from './contexts/OfflineSyncContext';
import { PreferencesProvider } from './contexts/PreferencesContext';
import { ToastProvider } from './contexts/ToastContext';
import { AddOfflineMemberPage } from './pages/AddOfflineMemberPage';
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminShellPage } from './pages/admin/AdminShellPage';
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
            <MessProvider>
              <OfflineSyncProvider>
                <NotificationProvider>
                  <BrowserRouter>
                    <EnvironmentBanner />
                    <Routes>
                      <Route path="/" element={<LandingPage />} />
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/areas" element={<AllAreasPage />} />
                      <Route path="/area/:slug" element={<AreaDiscoveryPage />} />
                      <Route path="/find-seat" element={<ToLetSearchPage />} />
                      <Route path="/find-seat/:postId" element={<ToLetSearchPage />} />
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
                      <Navigate to="/app/members" replace />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/members"
                  element={
                    <UserAccountGuard>
                      <MembersPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/members/add"
                  element={
                    <UserAccountGuard>
                      <AddOfflineMemberPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/members/:memberId"
                  element={
                    <UserAccountGuard>
                      <MemberDetailPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/rooms"
                  element={
                    <UserAccountGuard>
                      <RoomsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/meals/month"
                  element={
                    <UserAccountGuard>
                      <MealMonthPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/meal-settings"
                  element={
                    <UserAccountGuard>
                      <MealSettingsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/shopping-list"
                  element={
                    <UserAccountGuard>
                      <ShoppingListPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/bazar-booking"
                  element={
                    <UserAccountGuard>
                      <BazarBookingPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/bazar-settings"
                  element={
                    <UserAccountGuard>
                      <BazarSettingsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/deposits"
                  element={
                    <UserAccountGuard>
                      <DepositsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/fixed-costs"
                  element={
                    <UserAccountGuard>
                      <FixedCostsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/utility-meters"
                  element={
                    <UserAccountGuard>
                      <UtilityMetersPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/cook-salary"
                  element={
                    <UserAccountGuard>
                      <CookSalaryPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/water-wifi-keys"
                  element={
                    <UserAccountGuard>
                      <WaterWifiKeysPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/price-compare"
                  element={
                    <UserAccountGuard>
                      <PriceComparePage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/calendar"
                  element={
                    <UserAccountGuard>
                      <CalendarPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/history"
                  element={
                    <UserAccountGuard>
                      <HistoryPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/report"
                  element={
                    <UserAccountGuard>
                      <ReportPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/notices"
                  element={
                    <UserAccountGuard>
                      <NoticesPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/duty"
                  element={
                    <UserAccountGuard>
                      <DutyRosterPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/settings"
                  element={
                    <UserAccountGuard>
                      <SettingsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/my"
                  element={
                    <UserAccountGuard>
                      <MyDashboardPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/chat"
                  element={
                    <UserAccountGuard>
                      <MessChatPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/polls"
                  element={
                    <UserAccountGuard>
                      <PollsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/meetings"
                  element={
                    <UserAccountGuard>
                      <MeetingsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/comparison"
                  element={
                    <UserAccountGuard>
                      <ComparisonPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/settle-up"
                  element={
                    <UserAccountGuard>
                      <SettleUpPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/menu"
                  element={
                    <UserAccountGuard>
                      <MenuPlannerPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/inventory"
                  element={
                    <UserAccountGuard>
                      <InventoryPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/complaints"
                  element={
                    <UserAccountGuard>
                      <ComplaintsPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/emergency"
                  element={
                    <UserAccountGuard>
                      <EmergencyPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/visitor-log"
                  element={
                    <UserAccountGuard>
                      <VisitorLogPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/to-let"
                  element={
                    <UserAccountGuard>
                      <ManageToLetPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/archive/:messId"
                  element={
                    <UserAccountGuard>
                      <PastMessArchivePage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/my-history"
                  element={
                    <UserAccountGuard>
                      <PersonalHistoryPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/feed"
                  element={
                    <UserAccountGuard>
                      <FeedPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app"
                  element={
                    <UserAccountGuard>
                      <AppShellPage />
                    </UserAccountGuard>
                  }
                />
                <Route
                  path="/app/:tab"
                  element={
                    <UserAccountGuard>
                      <AppShellPage />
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
          </PreferencesProvider>
        </ToastProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
