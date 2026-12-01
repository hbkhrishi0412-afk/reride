import React, { useState, useEffect } from 'react';
import type { PaymentRequest, User } from '../types';
import { getPaymentRequestStatus } from '../services/paymentService';

interface PaymentStatusCardProps {
  currentUser: User;
}

const PaymentStatusCard: React.FC<PaymentStatusCardProps> = ({ currentUser }) => {
  const email = currentUser?.email ?? '';
  const [paymentRequest, setPaymentRequest] = useState<PaymentRequest | null>(null);
  const [loading, setLoading] = useState(Boolean(email));
  const [error, setError] = useState<string | null>(null);

  const loadPaymentStatus = async () => {
    if (!email) return;
    try {
      setLoading(true);
      setError(null);
      const request = await getPaymentRequestStatus(email);
      setPaymentRequest(request);
    } catch (err) {
      console.error('Error loading payment status:', err);
      setError('Unable to load payment status. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!email) {
      setLoading(false);
      return;
    }
    void loadPaymentStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when seller email changes
  }, [email]);

  if (!email) {
    return null;
  }

  if (loading) {
    return (
      <div className="rounded-lg bg-white p-6 shadow-md">
        <div className="animate-pulse">
          <div className="mb-4 h-4 w-1/4 rounded bg-gray-200"></div>
          <div className="h-3 w-1/2 rounded bg-gray-200"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border-l-4 border-red-400 bg-white p-6 shadow-md">
        <p className="mb-3 text-sm text-red-700">{error}</p>
        <button
          type="button"
          onClick={() => void loadPaymentStatus()}
          className="text-sm font-semibold text-reride-orange hover:underline"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!paymentRequest) {
    return null;
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending':
        return 'text-yellow-600 bg-yellow-100';
      case 'approved':
        return 'text-green-600 bg-green-100';
      case 'rejected':
        return 'text-red-600 bg-red-100';
      default:
        return 'text-gray-600 bg-gray-100';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending':
        return (
          <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z"
              clipRule="evenodd"
            />
          </svg>
        );
      case 'approved':
        return (
          <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
              clipRule="evenodd"
            />
          </svg>
        );
      case 'rejected':
        return (
          <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
              clipRule="evenodd"
            />
          </svg>
        );
      default:
        return null;
    }
  };

  const formatDate = (dateString: string | undefined) => {
    if (!dateString) return 'N/A';
    try {
      return new Date(dateString).toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch (error) {
      console.warn('Error formatting date:', dateString, error);
      return 'Invalid date';
    }
  };

  return (
    <div className="rounded-lg border-l-4 border-orange-500 bg-white p-6 shadow-md">
      <div className="flex items-start justify-between">
        <div className="flex items-start space-x-3">
          <div className={`rounded-full p-2 ${getStatusColor(paymentRequest.status || 'pending')}`}>
            {getStatusIcon(paymentRequest.status || 'pending')}
          </div>
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Payment Request Status</h3>
            <p className="text-sm text-gray-600">
              {paymentRequest.planId
                ? paymentRequest.planId.charAt(0).toUpperCase() + paymentRequest.planId.slice(1)
                : 'Unknown'}{' '}
              Plan - ₹{paymentRequest.amount ? paymentRequest.amount.toLocaleString('en-IN') : '0'}
              /month
            </p>
          </div>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-medium ${getStatusColor(paymentRequest.status || 'pending')}`}
        >
          {paymentRequest.status
            ? paymentRequest.status.charAt(0).toUpperCase() + paymentRequest.status.slice(1)
            : 'Pending'}
        </span>
      </div>

      <div className="mt-4 space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-gray-600">Requested:</span>
          <span className="text-gray-900">{formatDate(paymentRequest.requestedAt)}</span>
        </div>

        {paymentRequest.transactionId && (
          <div className="flex justify-between text-sm">
            <span className="text-gray-600">Transaction ID:</span>
            <span className="font-mono text-gray-900">{paymentRequest.transactionId}</span>
          </div>
        )}

        {paymentRequest.paymentMethod && (
          <div className="flex justify-between text-sm">
            <span className="text-gray-600">Payment Method:</span>
            <span className="text-gray-900">
              {paymentRequest.paymentMethod.replace('_', ' ').toUpperCase()}
            </span>
          </div>
        )}

        {paymentRequest.status === 'approved' && paymentRequest.approvedAt && (
          <div className="flex justify-between text-sm">
            <span className="text-gray-600">Approved:</span>
            <span className="text-gray-900">{formatDate(paymentRequest.approvedAt)}</span>
          </div>
        )}

        {paymentRequest.status === 'rejected' && paymentRequest.rejectedAt && (
          <div className="flex justify-between text-sm">
            <span className="text-gray-600">Rejected:</span>
            <span className="text-gray-900">{formatDate(paymentRequest.rejectedAt)}</span>
          </div>
        )}

        {paymentRequest.status === 'rejected' && paymentRequest.rejectionReason && (
          <div className="mt-3 rounded-lg bg-red-50 p-3">
            <p className="text-sm text-red-800">
              <strong>Rejection Reason:</strong> {paymentRequest.rejectionReason}
            </p>
          </div>
        )}

        {paymentRequest.status === 'pending' && (
          <div className="mt-3 rounded-lg bg-yellow-50 p-3">
            <p className="text-sm text-yellow-800">
              <strong>Note:</strong> Your payment request is under review. Plan activation typically
              takes 1-2 business days after payment verification.
            </p>
          </div>
        )}

        {paymentRequest.status === 'approved' && (
          <div className="mt-3 rounded-lg bg-green-50 p-3">
            <p className="text-sm text-green-800">
              <strong>Congratulations!</strong> Your payment has been verified and your{' '}
              {paymentRequest.planId
                ? paymentRequest.planId.charAt(0).toUpperCase() + paymentRequest.planId.slice(1)
                : 'plan'}{' '}
              plan is now active.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default PaymentStatusCard;
