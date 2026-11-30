import React from 'react';
import { useLocation } from 'react-router-dom';
import type { User } from '../../types';
import { View } from '../../types';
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
  const { pathname } = useLocation();
  const onLogin = () => onNavigate(View.CUSTOMER_LOGIN);
  const path = pathname.replace(/\/+$/, '');

  const spotId = /^\/parking\/spot\/([^/]+)$/.exec(path)?.[1];
  if (spotId) return <ParkingSpotDetail key={spotId} id={decodeURIComponent(spotId)} currentUser={currentUser} onLogin={onLogin} />;
  if (path === '/parking/list') return <ParkingListSpot currentUser={currentUser} onLogin={onLogin} />;
  if (path === '/parking/my') return <MyParking currentUser={currentUser} onLogin={onLogin} />;
  return <ParkingSearch />;
};

export default ParkingHub;
