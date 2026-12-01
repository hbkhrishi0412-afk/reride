import React, { useMemo, useState } from 'react';
import MobileHeader from './MobileHeader';
import MobileBottomNav from './MobileBottomNav';
import MobileBrandTopBar from './MobileBrandTopBar';
import { useTranslationRefresh } from './TranslationProvider';
import type { User } from '../types';
import { View as ViewEnum } from '../types';

interface MobileLayoutProps {
  children: React.ReactNode;
  showHeader?: boolean;
  showBottomNav?: boolean;
  showBrandBar?: boolean;
  headerTitle?: string;
  headerActions?: React.ReactNode;
  showBack?: boolean;
  onBack?: () => void;
  currentView: ViewEnum;
  onNavigate: (view: ViewEnum) => void;
  currentUser: User | null;
  onLogout: () => void | Promise<void>;
  wishlistCount?: number;
  inboxCount?: number;
  compareCount?: number;
  /** Unread in-app notifications (Activity); drives header bell dot. */
  unreadNotificationCount?: number;
  userLocation?: string;
  selectedCity?: string;
  /**
   * Logged-in service provider (separate identity from `currentUser`). Passed
   * through to `MobileHeader` so the slide-out menu reflects auth state for
   * service providers (avoids "Guest / Not logged in" while a provider is
   * actively signed in).
   */
  serviceProvider?: { name?: string; email?: string } | null;
}

/**
 * Unified Mobile Layout Wrapper
 * Provides consistent structure for all mobile app views
 * Handles safe areas, fixed headers, and bottom navigation
 * Optimized with React.memo for performance
 */
export const MobileLayout: React.FC<MobileLayoutProps> = React.memo(
  ({
    children,
    showHeader = true,
    showBottomNav = true,
    showBrandBar = true,
    headerTitle,
    headerActions,
    showBack = false,
    onBack,
    currentView,
    onNavigate,
    currentUser,
    onLogout,
    wishlistCount = 0,
    inboxCount = 0,
    compareCount = 0,
    unreadNotificationCount = 0,
    serviceProvider = null,
    userLocation = '',
    selectedCity = '',
  }) => {
    const { lang: uiLang, epoch: langEpoch } = useTranslationRefresh();
    const [showMenu, setShowMenu] = useState(false);
    const shouldRenderHeader = showHeader || showMenu;
    const headerRow = showHeader ? 'var(--mobile-header)' : '0px';
    const brandBar = showBrandBar ? 'var(--mobile-brand-bar)' : '0px';

    // Spacers use the same px variables as the fixed bars. Height is 100% of the
    // fixed shell, not 100vh, so a short phone and a tall phone keep the same frame.
    const mainStyles = useMemo(() => {
      const safeAreaTop = 'env(safe-area-inset-top, 0px)';
      const safeAreaBottom = 'env(safe-area-inset-bottom, 0px)';
      const topChrome = `calc(${safeAreaTop} + ${brandBar} + ${headerRow})`;
      const bottomNavReserve = showBottomNav
        ? 'calc(var(--mobile-tab-bar) + env(safe-area-inset-bottom, 0px))'
        : '0px';

      return {
        height: `calc(100% - ${topChrome} - ${bottomNavReserve})`,
        marginTop: topChrome,
        marginBottom: bottomNavReserve,
        paddingTop: 0,
        paddingBottom: showBottomNav ? '0px' : safeAreaBottom,
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
        WebkitOverflowScrolling: 'touch' as const,
        overscrollBehavior: 'contain' as const,
      };
    }, [brandBar, headerRow, showBottomNav]);

    // Check if this is the Home or Login view to allow gradient background
    const shouldShowGradient = useMemo(() => {
      const isHomeView = currentView === ViewEnum.HOME;
      const isLoginView = [
        ViewEnum.LOGIN_PORTAL,
        ViewEnum.CUSTOMER_LOGIN,
        ViewEnum.SELLER_LOGIN,
        ViewEnum.ADMIN_LOGIN,
      ].includes(currentView);
      return isHomeView || isLoginView;
    }, [currentView]);

    return (
      <div
        className="native-app fixed inset-0 overflow-hidden"
        style={
          shouldShowGradient
            ? {
                background: 'transparent',
              }
            : {}
        }
      >
        {showBrandBar && (
          <MobileBrandTopBar
            key={`brand-bar-${uiLang}-${langEpoch}`}
            onNavigate={onNavigate}
            wishlistCount={wishlistCount}
            compareCount={compareCount}
            unreadNotificationCount={unreadNotificationCount}
            showNotifications={Boolean(currentUser || serviceProvider)}
            showLogin={!currentUser && !serviceProvider}
            onLogin={() => onNavigate(ViewEnum.LOGIN_PORTAL)}
            userLocation={userLocation}
            selectedCity={selectedCity}
            currentUser={currentUser}
            serviceProvider={serviceProvider}
          />
        )}
        {shouldRenderHeader && (
          <MobileHeader
            key={`mobile-header-${uiLang}-${langEpoch}`}
            onNavigate={onNavigate}
            currentUser={currentUser}
            onLogout={onLogout}
            title={headerTitle || 'ReRide'}
            showBack={showBack}
            onBack={onBack}
            rightAction={headerActions}
            currentView={currentView}
            showMenu={showMenu}
            onToggleMenu={() => setShowMenu(!showMenu)}
            unreadNotificationCount={unreadNotificationCount}
            compareCount={compareCount}
            wishlistCount={wishlistCount}
            inboxCount={inboxCount}
            serviceProvider={serviceProvider}
            showTitleBar={showHeader}
          />
        )}

        <main
          id="mobile-app-scroll-root"
          className="native-scroll flex min-h-0 w-full flex-col overflow-y-auto overflow-x-hidden"
          style={{
            ...mainStyles,
            background: shouldShowGradient
              ? 'transparent'
              : 'linear-gradient(180deg, #FAFAFA 0%, #FFFFFF 100%)',
          }}
        >
          {children}
        </main>

        {showBottomNav && (
          <MobileBottomNav
            key={`bottom-nav-${uiLang}-${langEpoch}`}
            currentView={currentView}
            onNavigate={onNavigate}
            currentUser={currentUser}
            wishlistCount={wishlistCount}
            inboxCount={inboxCount}
            onToggleMenu={() => setShowMenu(!showMenu)}
            serviceProvider={serviceProvider}
          />
        )}
      </div>
    );
  }
);

MobileLayout.displayName = 'MobileLayout';

export default MobileLayout;
