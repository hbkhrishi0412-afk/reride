/**
 * Read-only Universal Checklist disclosure on listing detail.
 */
import React, { useMemo } from 'react';
import { VehicleCategory } from '../vehicle-category';
import { groupBySection, getSellerDefinitions } from '../lib/universalChecklist';
import type { UniversalSellerChecklist, VahanSnapshot } from '../lib/vehicleDisclosureChecklist';
import type { ListingChecklistTier } from '../lib/universalChecklist/types';
import { computeListingTier } from '../lib/universalChecklist/helpers';
import { isSensitiveDisclosureItem } from '../utils/vehiclePrivacy';

interface SellerDisclosureDisplayProps {
  checklist?: UniversalSellerChecklist | null;
  category?: VehicleCategory;
  vahanSnapshot?: VahanSnapshot | null;
}

export const SellerDisclosureDisplay: React.FC<SellerDisclosureDisplayProps> = ({
  checklist,
  category = VehicleCategory.FOUR_WHEELER,
  vahanSnapshot,
}) => {
  const tier: ListingChecklistTier | null = useMemo(() => {
    if (!checklist?.items?.length) return null;
    return computeListingTier(checklist, category);
  }, [checklist, category]);

  const sections = useMemo(() => {
    if (!checklist?.items?.length) return [];
    const defs = getSellerDefinitions(category);
    const answered = defs.filter(d => {
      const it = checklist.items.find(i => i.id === d.id);
      return it?.status;
    });
    return groupBySection(answered);
  }, [checklist, category]);

  if (!sections.length && !vahanSnapshot) return null;

  return (
    <div className="space-y-4">
      {tier && (
        <div
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
            tier === 'verified'
              ? 'border border-emerald-200 bg-emerald-100 text-emerald-800'
              : 'border border-amber-200 bg-amber-100 text-amber-800'
          }`}
        >
          {tier === 'verified'
            ? '✓ Full disclosure — Self Reported'
            : 'Basic Listing — Self Reported'}
        </div>
      )}

      {sections.length > 0 && (
        <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-4">
          <h4 className="mb-3 text-sm font-bold text-gray-900">
            Seller disclosure (Universal Checklist)
          </h4>
          {sections.map(section => (
            <div key={section.sectionId} className="mb-4 last:mb-0">
              <p className="mb-2 text-xs font-semibold text-gray-700">{section.sectionTitle}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {section.items.map(def => {
                  const item = checklist!.items.find(i => i.id === def.id);
                  if (!item?.status) return null;
                  const isSensitive = isSensitiveDisclosureItem(def.id);
                  return (
                    <div
                      key={def.id}
                      className="flex items-start gap-2 rounded-lg border border-emerald-100 bg-white p-2"
                    >
                      {item.photoUrl && !isSensitive && (
                        <img
                          src={item.photoUrl}
                          alt=""
                          className="h-12 w-12 shrink-0 rounded object-cover"
                        />
                      )}
                      {item.photoUrl && isSensitive && (
                        <span className="inline-flex shrink-0 items-center rounded-md bg-gray-100 px-2 py-1 text-[10px] font-semibold text-gray-700">
                          Document uploaded
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-[10px] leading-tight text-gray-500">{def.label}</p>
                        <p
                          className={`text-sm font-bold uppercase ${
                            item.status === 'pass'
                              ? 'text-green-700'
                              : item.status === 'fail'
                                ? 'text-red-700'
                                : 'text-gray-600'
                          }`}
                        >
                          {item.status}
                        </p>
                        {item.notes && !isSensitive && (
                          <p className="truncate text-xs text-gray-600">{item.notes}</p>
                        )}
                        {item.notes && isSensitive && (
                          <p className="text-xs text-gray-500">Sensitive details hidden</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {checklist?.completedAt && (
            <p className="mt-2 text-xs text-gray-500">
              Completed {new Date(checklist.completedAt).toLocaleDateString('en-IN')}
            </p>
          )}
        </div>
      )}

      {vahanSnapshot && (
        <div className="rounded-xl border border-purple-100 bg-purple-50/40 p-4">
          <h4 className="mb-2 text-sm font-bold text-gray-900">Government RC data</h4>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            {vahanSnapshot.ownerCount != null && (
              <div>
                <dt className="text-gray-500">Owners</dt>
                <dd className="font-medium">{vahanSnapshot.ownerCount}</dd>
              </div>
            )}
            {vahanSnapshot.fitnessUpto && (
              <div>
                <dt className="text-gray-500">Fitness upto</dt>
                <dd className="font-medium">{vahanSnapshot.fitnessUpto}</dd>
              </div>
            )}
            {vahanSnapshot.insuranceUpto && (
              <div>
                <dt className="text-gray-500">Insurance upto</dt>
                <dd className="font-medium">{vahanSnapshot.insuranceUpto}</dd>
              </div>
            )}
            <div>
              <dt className="text-gray-500">Hypothecation</dt>
              <dd className="font-medium">
                {vahanSnapshot.hypothecation ? vahanSnapshot.hypothecationBank || 'Yes' : 'None'}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
};

export default SellerDisclosureDisplay;
