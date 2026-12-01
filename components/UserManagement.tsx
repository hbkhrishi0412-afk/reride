import React, { useMemo, useState } from 'react';
import type { User, View } from '../types.js';
import { View as ViewEnum } from '../types.js';
import PasswordInput from './PasswordInput.js';
import PageHeader from './PageHeader';

interface UserManagementProps {
  users: User[];
  currentUser: User;
  onToggleUserStatus: (email: string) => void;
  onDeleteUser: (email: string) => void;
  onCreateUser: (userData: Omit<User, 'status'>) => Promise<{ success: boolean; reason: string }>;
  onNavigate: (view: View) => void;
}

type RoleFilter = 'all' | 'customer' | 'seller';

const initialFormState: Omit<User, 'status' | 'createdAt'> = {
  name: '',
  email: '',
  password: '',
  mobile: '',
  role: 'customer',
  location: '',
  address: '',
};

// Create User Modal
const CreateUserModal: React.FC<{
  onClose: () => void;
  onCreateUser: (userData: Omit<User, 'status'>) => Promise<{ success: boolean; reason: string }>;
}> = ({ onClose, onCreateUser }) => {
  const [formData, setFormData] = useState(initialFormState);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setError('');
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    if (!formData.name || !formData.email || !formData.password || !formData.mobile) {
      setError('All fields are required.');
      setIsLoading(false);
      return;
    }
    if (formData.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      setIsLoading(false);
      return;
    }

    try {
      const result = await onCreateUser({ ...formData, createdAt: new Date().toISOString() });
      if (result.success) {
        onClose();
        // Reset form
        setFormData(initialFormState);
      } else {
        setError(result.reason);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-60 p-4">
      <div className="w-full max-w-md rounded-lg bg-white shadow-2xl">
        <form onSubmit={handleSubmit}>
          <div className="p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold text-reride-text-dark dark:text-reride-text-dark">
                Create New User
              </h2>
              <button
                type="button"
                onClick={onClose}
                className="text-2xl text-reride-text-dark hover:text-reride-text-dark dark:text-reride-text-dark dark:hover:text-reride-text-dark"
              >
                &times;
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark">
                  Full Name
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  required
                  className="mt-1 block w-full rounded-md border p-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark">
                  Email
                </label>
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  required
                  className="mt-1 block w-full rounded-md border p-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  name="mobile"
                  value={formData.mobile}
                  onChange={handleChange}
                  required
                  className="mt-1 block w-full rounded-md border p-2"
                />
              </div>
              <PasswordInput
                label="Password"
                name="password"
                value={formData.password || ''}
                onChange={handleChange}
                placeholder="Enter password"
                className="mt-1 block w-full rounded-md border p-2"
                required
              />
              <div>
                <label className="block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark">
                  Role
                </label>
                <select
                  name="role"
                  value={formData.role}
                  onChange={handleChange}
                  className="mt-1 block w-full rounded-md border p-2"
                >
                  <option value="customer">Customer</option>
                  <option value="seller">Seller</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark">
                  Location (City)
                </label>
                <input
                  type="text"
                  name="location"
                  value={formData.location}
                  onChange={handleChange}
                  placeholder="e.g., Mumbai, Delhi"
                  className="mt-1 block w-full rounded-md border p-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark">
                  Full Address
                </label>
                <textarea
                  name="address"
                  value={formData.address || ''}
                  onChange={e => setFormData(prev => ({ ...prev, address: e.target.value }))}
                  placeholder="e.g., 123 Main Street, Andheri, Mumbai, Maharashtra 400053"
                  rows={3}
                  className="mt-1 block w-full resize-none rounded-md border p-2"
                />
              </div>
              {error && <p className="text-sm text-reride-orange">{error}</p>}
            </div>
          </div>
          <div className="flex justify-end gap-4 rounded-b-lg bg-white px-6 py-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="rounded-md bg-gray-100 px-4 py-2 text-reride-text-dark hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="btn-brand-primary rounded-md px-4 py-2 text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoading ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const UserManagement: React.FC<UserManagementProps> = ({
  users,
  currentUser,
  onToggleUserStatus,
  onDeleteUser,
  onCreateUser,
  onNavigate,
}) => {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const filteredUsers = useMemo(() => {
    if (roleFilter === 'all') return users;
    return users.filter(user => user.role === roleFilter);
  }, [users, roleFilter]);

  const filterActions = (
    <select
      value={roleFilter}
      onChange={e => setRoleFilter(e.target.value as RoleFilter)}
      className="rounded-lg border border-gray-200 bg-white p-2 dark:border-gray-300 dark:text-reride-text-dark"
    >
      <option value="all">All Users</option>
      <option value="customer">Customers</option>
      <option value="seller">Sellers</option>
    </select>
  );

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        title="User Management"
        backLabel="Back to Admin Dashboard"
        onBack={() => onNavigate(ViewEnum.ADMIN_PANEL)}
        rightSlot={
          <button
            onClick={() => setIsCreateModalOpen(true)}
            className="rounded-lg bg-reride-orange px-4 py-2 font-bold text-white transition-colors hover:bg-reride-orange-hover"
          >
            Create User
          </button>
        }
      />

      <div className="rounded-lg bg-white p-6 shadow-md">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold text-reride-text-dark dark:text-reride-text-dark">
            All Users
          </h2>
          <div>{filterActions}</div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-white dark:bg-white">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase">Name</th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase">Email</th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase">Role</th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase">Member Since</th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700">
              {filteredUsers.map(user => {
                const isCurrentUser = user.email === currentUser.email;
                const memberSince = user.createdAt || user.joinedDate;
                const formattedDate = memberSince
                  ? (() => {
                      try {
                        const date = new Date(memberSince);
                        if (!isNaN(date.getTime())) {
                          return date.toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          });
                        }
                      } catch (e) {
                        // Invalid date
                      }
                      return 'N/A';
                    })()
                  : 'N/A';
                return (
                  <tr key={user.email}>
                    <td className="px-6 py-4">{user.name}</td>
                    <td className="px-6 py-4">{user.email}</td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex rounded-full px-2 text-xs font-semibold leading-5 ${user.role === 'admin' ? 'bg-reride-orange-light text-reride-orange' : user.role === 'seller' ? 'brand-badge-orange' : 'bg-reride-orange-light text-reride-orange'}`}
                      >
                        {user.role}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex rounded-full px-2 text-xs font-semibold leading-5 ${user.status === 'active' ? 'bg-reride-orange-light text-reride-orange' : 'bg-gray-100 text-reride-text-dark'}`}
                      >
                        {user.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-400">
                      {formattedDate}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm font-medium">
                      <button
                        onClick={() => onToggleUserStatus(user.email)}
                        disabled={isCurrentUser}
                        className={`mr-3 ${user.status === 'active' ? 'text-reride-text-dark hover:text-reride-text-dark' : 'text-reride-orange hover:text-reride-orange'} disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        {user.status === 'active' ? 'Deactivate' : 'Reactivate'}
                      </button>
                      <button
                        onClick={() => onDeleteUser(user.email)}
                        disabled={isCurrentUser}
                        className="text-reride-orange hover:text-reride-orange disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {isCreateModalOpen && (
        <CreateUserModal onClose={() => setIsCreateModalOpen(false)} onCreateUser={onCreateUser} />
      )}
    </div>
  );
};

export default UserManagement;
