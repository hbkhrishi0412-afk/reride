import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { User } from '../../types';
import { View } from '../../types';
import { pushHardwareBackHandler } from '../../utils/hardwareBackRegistry';
import ParkingSearch from './ParkingSearch';
import ParkingSpotDetail from './ParkingSpotDetail';
import ParkingListSpot from './ParkingListSpot';
import MyParking from './MyParking';

interface Props {
  currentUser: User | null;
  onNavigate: (view: View) => void;
}

/** Sub-router for everything under /parking (the app shell maps all of it to View.PARKING). */
const ParkingHub: React.FC<Props> = ({ currentUser, onNavigate }) => {
  const { pathname, search } = useLocation();
  const routerNavigate = useNavigate();
  const path = pathname.replace(/\/+$/, '');

  useEffect(() => {
    if (path === '/parking' || path === '') return;
    return pushHardwareBackHandler(() => {
      routerNavigate('/parking');
      return true;
    });
  }, [path, routerNavigate]);

  const onLogin = () => {
    try {
      sessionStorage.setItem('reride.postLoginPath', `${pathname}${search}`);
    } catch {
      /* ignore */
    }
    onNavigate(View.CUSTOMER_LOGIN);
  };

  const spotId = /^\/parking\/spot\/([^/]+)$/.exec(path)?.[1];
  if (spotId)
    return (
      <ParkingSpotDetail
        key={spotId}
        id={decodeURIComponent(spotId)}
        currentUser={currentUser}
        onLogin={onLogin}
      />
    );
  if (path === '/parking/list')
    return <ParkingListSpot currentUser={currentUser} onLogin={onLogin} />;
  if (path === '/parking/my') return <MyParking currentUser={currentUser} onLogin={onLogin} />;
  return <ParkingSearch />;
};

export default ParkingHub;
