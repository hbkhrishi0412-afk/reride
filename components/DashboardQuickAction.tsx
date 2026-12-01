import React from 'react';

interface DashboardQuickActionProps {
  label: string;
  icon: React.ReactNode;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

const DashboardQuickAction: React.FC<DashboardQuickActionProps> = ({ label, icon, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="cursor-pointer rounded-lg border-2 border-dashed border-gray-300 p-4 text-center transition-colors hover:border-reride-orange"
  >
    <div className="mx-auto mb-2 h-8 w-8 text-gray-400">{icon}</div>
    <span className="text-sm text-gray-600">{label}</span>
  </button>
);

export default DashboardQuickAction;
