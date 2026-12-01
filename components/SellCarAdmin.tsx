import React, { useState, useEffect } from 'react';
import { View as ViewEnum } from '../types';
import { sellCarAPI } from '../services/sellCarService';
import { useApp } from './AppProvider';

interface SellCarSubmission {
  _id?: string;
  registration: string;
  make: string;
  model: string;
  variant: string;
  year: string;
  /** Present on new submissions; older rows may omit. */
  state?: string;
  district: string;
  noOfOwners: string;
  kilometers: string;
  fuelType: string;
  transmission: string;
  customerContact: string;
  submittedAt: string;
  status: 'pending' | 'contacted' | 'completed' | 'rejected';
  adminNotes?: string;
  estimatedPrice?: number;
  updatedAt?: string;
}

interface SellCarAdminProps {
  onNavigate: (view: ViewEnum) => void;
  /** When true, render for use inside AdminPanel (no full-page chrome or “back to home”). */
  embedded?: boolean;
}

const SellCarAdmin: React.FC<SellCarAdminProps> = ({ onNavigate, embedded = false }) => {
  const { addToast, runIfConfirmed } = useApp();
  const [submissions, setSubmissions] = useState<SellCarSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedSubmission, setSelectedSubmission] = useState<SellCarSubmission | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [estimatedPrice, setEstimatedPrice] = useState('');
  const [newStatus, setNewStatus] = useState<'pending' | 'contacted' | 'completed' | 'rejected'>(
    'pending'
  );

  const itemsPerPage = 10;

  useEffect(() => {
    fetchSubmissions();
  }, [currentPage, statusFilter, searchTerm]);

  const fetchSubmissions = async () => {
    try {
      setLoading(true);
      const result = await sellCarAPI.getSubmissions({
        page: currentPage,
        limit: itemsPerPage,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        search: searchTerm || undefined,
      });

      if (result.success && result.data) {
        setSubmissions(result.data);
        setTotalPages(result.pagination?.pages || 1);
      } else {
        setError(result.error || 'Failed to fetch submissions');
      }
    } catch (err) {
      setError('Failed to fetch submissions');
      console.error('Error fetching submissions:', err);
    } finally {
      setLoading(false);
    }
  };

  const updateSubmission = async (id: string | undefined, updates: Partial<SellCarSubmission>) => {
    if (!id) return;
    try {
      const result = await sellCarAPI.updateSubmission(id, {
        status: updates.status,
        adminNotes: updates.adminNotes,
        estimatedPrice: updates.estimatedPrice,
      });

      if (result.success) {
        fetchSubmissions();
        setSelectedSubmission(null);
        setAdminNotes('');
        setEstimatedPrice('');
      } else {
        addToast(result.error || 'Failed to update submission', 'error');
      }
    } catch (err) {
      addToast('Failed to update submission', 'error');
      console.error('Error updating submission:', err);
    }
  };

  const deleteSubmission = async (id: string) => {
    void runIfConfirmed(
      'Are you sure you want to delete this submission?',
      async () => {
        try {
          const result = await sellCarAPI.deleteSubmission(id);

          if (result.success) {
            fetchSubmissions();
          } else {
            addToast(result.error || 'Failed to delete submission', 'error');
          }
        } catch (err) {
          addToast('Failed to delete submission', 'error');
          console.error('Error deleting submission:', err);
        }
      },
      { variant: 'danger' }
    );
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending':
        return 'bg-yellow-100 text-yellow-800';
      case 'contacted':
        return 'bg-blue-100 text-blue-800';
      case 'completed':
        return 'bg-green-100 text-green-800';
      case 'rejected':
        return 'bg-red-100 text-red-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (loading) {
    return (
      <div
        className={
          embedded
            ? 'flex min-h-[280px] items-center justify-center'
            : 'flex min-h-screen items-center justify-center bg-gray-50'
        }
      >
        <div className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-purple-600"></div>
          <p className="text-gray-600">Loading submissions...</p>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? 'min-h-0' : 'min-h-screen bg-gray-50'}>
      {!embedded && (
        <div className="border-b bg-white shadow-sm">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between py-6">
              <div>
                <h1 className="text-3xl font-bold text-gray-900">Sell Car Submissions</h1>
                <p className="mt-1 text-gray-600">Manage customer car selling requests</p>
              </div>
              <button
                onClick={() => onNavigate(ViewEnum.HOME)}
                className="rounded-lg bg-purple-600 px-4 py-2 text-white transition-colors hover:bg-purple-700"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      )}

      {embedded && (
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Intake</p>
          <h2 className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl">
            Sell car submissions
          </h2>
          <p className="mt-1 text-sm text-slate-600">Manage customer car selling requests</p>
        </div>
      )}

      {/* Filters */}
      <div className={embedded ? '' : 'mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8'}>
        <div className="mb-6 rounded-lg bg-white p-6 shadow-sm">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">Search</label>
              <input
                type="text"
                placeholder="Search by registration, make, model, or contact..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">Status Filter</label>
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500"
              >
                <option value="all">All Status</option>
                <option value="pending">Pending</option>
                <option value="contacted">Contacted</option>
                <option value="completed">Completed</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                onClick={() => {
                  setSearchTerm('');
                  setStatusFilter('all');
                  setCurrentPage(1);
                }}
                className="rounded-md bg-gray-200 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-300"
              >
                Clear Filters
              </button>
            </div>
          </div>
        </div>

        {/* Error Message */}
        {error && (
          <div className="mb-6 rounded border border-red-400 bg-red-100 px-4 py-3 text-red-700">
            {error}
          </div>
        )}

        {/* Submissions Table */}
        <div className="overflow-hidden rounded-lg bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    Registration
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    Car Details
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    Contact
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    Status
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    Submitted
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {submissions.map((submission, index) => (
                  <tr
                    key={
                      submission._id ??
                      `sub-${index}-${submission.registration}-${submission.submittedAt}`
                    }
                    className="hover:bg-gray-50"
                  >
                    <td className="whitespace-nowrap px-6 py-4">
                      <div className="text-sm font-medium text-gray-900">
                        {submission.registration}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <div className="text-sm text-gray-900">
                        {submission.year} {submission.make} {submission.model}
                      </div>
                      <div className="text-sm text-gray-500">
                        {submission.variant} • {submission.fuelType} • {submission.transmission}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <div className="text-sm text-gray-900">{submission.customerContact}</div>
                      <div className="text-sm text-gray-500">
                        {[submission.state, submission.district].filter(Boolean).join(', ') ||
                          submission.district}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <span
                        className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${getStatusColor(submission.status)}`}
                      >
                        {submission.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                      {formatDate(submission.submittedAt)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm font-medium">
                      <div className="flex space-x-2">
                        <button
                          onClick={() => setSelectedSubmission(submission)}
                          className="text-purple-600 hover:text-purple-900"
                        >
                          View
                        </button>
                        <button
                          onClick={() => submission._id && deleteSubmission(submission._id)}
                          className="text-red-600 hover:text-red-900"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-gray-200 bg-white px-4 py-3 sm:px-6">
              <div className="flex flex-1 justify-between sm:hidden">
                <button
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                  className="relative inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                  className="relative ml-3 inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
              <div className="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-gray-700">
                    Showing page <span className="font-medium">{currentPage}</span> of{' '}
                    <span className="font-medium">{totalPages}</span>
                  </p>
                </div>
                <div>
                  <nav className="relative z-0 inline-flex -space-x-px rounded-md shadow-sm">
                    <button
                      onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                      disabled={currentPage === 1}
                      className="relative inline-flex items-center rounded-l-md border border-gray-300 bg-white px-2 py-2 text-sm font-medium text-gray-500 hover:bg-gray-50 disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                      disabled={currentPage === totalPages}
                      className="relative inline-flex items-center rounded-r-md border border-gray-300 bg-white px-2 py-2 text-sm font-medium text-gray-500 hover:bg-gray-50 disabled:opacity-50"
                    >
                      Next
                    </button>
                  </nav>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Submission Detail Modal */}
      {selectedSubmission && (
        <div className="fixed inset-0 z-50 h-full w-full overflow-y-auto bg-gray-600 bg-opacity-50">
          <div className="relative top-20 mx-auto w-11/12 rounded-md border bg-white p-5 shadow-lg md:w-3/4 lg:w-1/2">
            <div className="mt-3">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-lg font-medium text-gray-900">Submission Details</h3>
                <button
                  onClick={() => setSelectedSubmission(null)}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>

              <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Registration Number
                  </label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.registration}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Make & Model</label>
                  <p className="mt-1 text-sm text-gray-900">
                    {selectedSubmission.make} {selectedSubmission.model}
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Variant</label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.variant}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Year</label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.year}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">State / UT</label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.state || '—'}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">District</label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.district}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Number of Owners
                  </label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.noOfOwners}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Kilometers</label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.kilometers}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Fuel Type</label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.fuelType}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Transmission</label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.transmission}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Customer Contact
                  </label>
                  <p className="mt-1 text-sm text-gray-900">{selectedSubmission.customerContact}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Current Status</label>
                  <span
                    className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${getStatusColor(selectedSubmission.status)}`}
                  >
                    {selectedSubmission.status}
                  </span>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Submitted At</label>
                  <p className="mt-1 text-sm text-gray-900">
                    {formatDate(selectedSubmission.submittedAt)}
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">
                    Update Status
                  </label>
                  <select
                    value={newStatus}
                    onChange={e =>
                      setNewStatus(
                        e.target.value as 'pending' | 'contacted' | 'completed' | 'rejected'
                      )
                    }
                    className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  >
                    <option value="pending">Pending</option>
                    <option value="contacted">Contacted</option>
                    <option value="completed">Completed</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">
                    Admin Notes
                  </label>
                  <textarea
                    value={adminNotes}
                    onChange={e => setAdminNotes(e.target.value)}
                    placeholder="Add notes about this submission..."
                    rows={3}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">
                    Estimated Price (₹)
                  </label>
                  <input
                    type="number"
                    value={estimatedPrice}
                    onChange={e => setEstimatedPrice(e.target.value)}
                    placeholder="Enter estimated price..."
                    className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              </div>

              <div className="mt-6 flex justify-end space-x-3">
                <button
                  onClick={() => setSelectedSubmission(null)}
                  className="rounded-md bg-gray-200 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-300"
                >
                  Cancel
                </button>
                <button
                  onClick={() =>
                    updateSubmission(selectedSubmission._id, {
                      status: newStatus,
                      adminNotes,
                      estimatedPrice: estimatedPrice ? parseFloat(estimatedPrice) : undefined,
                    })
                  }
                  className="rounded-md bg-purple-600 px-4 py-2 text-white transition-colors hover:bg-purple-700"
                >
                  Update Submission
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SellCarAdmin;
