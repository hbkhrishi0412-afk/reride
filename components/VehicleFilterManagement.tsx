import React, { useState, useEffect, memo } from 'react';
import type { VehicleData } from '../types';
import { VehicleCategory } from '../types';
import {
  getVehicleData,
  createVehicleData,
  updateVehicleData,
  deleteVehicleData,
} from '../services/vehicleDataService';
import { useApp } from './AppProvider';

interface VehicleFilterManagementProps {
  onDataUpdate?: (data: VehicleData) => void;
}

interface VehicleDataItem {
  _id?: string;
  category: string;
  make: string;
  model: string;
  variants: string[];
  createdAt?: Date;
  updatedAt?: Date;
}

const VehicleFilterManagement: React.FC<VehicleFilterManagementProps> = memo(({ onDataUpdate }) => {
  const { runIfConfirmed } = useApp();
  const [vehicleData, setVehicleData] = useState<VehicleData>({});
  const [vehicleDataItems, setVehicleDataItems] = useState<VehicleDataItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<VehicleDataItem | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');

  // Form state for adding/editing
  const [formData, setFormData] = useState({
    category: '',
    make: '',
    model: '',
    variants: [] as string[],
    newVariant: '',
  });

  useEffect(() => {
    loadVehicleData();
  }, []);

  const loadVehicleData = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const data = await getVehicleData();
      setVehicleData(data);

      // Transform data to flat structure for management
      const items: VehicleDataItem[] = [];
      Object.entries(data).forEach(([category, makes]) => {
        makes.forEach(make => {
          make.models.forEach(model => {
            items.push({
              category,
              make: make.name,
              model: model.name,
              variants: model.variants,
            });
          });
        });
      });
      setVehicleDataItems(items);

      if (onDataUpdate) {
        onDataUpdate(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load vehicle data');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddVariant = () => {
    if (formData.newVariant.trim()) {
      setFormData(prev => ({
        ...prev,
        variants: [...prev.variants, prev.newVariant.trim()],
        newVariant: '',
      }));
    }
  };

  const handleRemoveVariant = (index: number) => {
    setFormData(prev => ({
      ...prev,
      variants: prev.variants.filter((_, i) => i !== index),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.category || !formData.make || !formData.model || formData.variants.length === 0) {
      setError('Please fill in all required fields');
      return;
    }

    try {
      setError(null);

      if (editingItem) {
        // Update existing item
        const result = await updateVehicleData(editingItem._id!, {
          category: formData.category,
          make: formData.make,
          model: formData.model,
          variants: formData.variants,
        });

        if (result.success) {
          await loadVehicleData();
          setEditingItem(null);
          resetForm();
        } else {
          setError(result.error || 'Failed to update vehicle data');
        }
      } else {
        // Create new item
        const result = await createVehicleData({
          category: formData.category,
          make: formData.make,
          model: formData.model,
          variants: formData.variants,
        });

        if (result.success) {
          await loadVehicleData();
          resetForm();
        } else {
          setError(result.error || 'Failed to create vehicle data');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    }
  };

  const handleEdit = (item: VehicleDataItem) => {
    setEditingItem(item);
    setFormData({
      category: item.category,
      make: item.make,
      model: item.model,
      variants: [...item.variants],
      newVariant: '',
    });
    setIsAdding(true);
  };

  const handleDelete = async (item: VehicleDataItem) => {
    if (!item._id) return;

    void runIfConfirmed(
      'Are you sure you want to delete this vehicle data?',
      async () => {
        try {
          const result = await deleteVehicleData(item._id!);
          if (result.success) {
            await loadVehicleData();
          } else {
            setError(result.error || 'Failed to delete vehicle data');
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'An error occurred');
        }
      },
      { variant: 'danger' }
    );
  };

  const resetForm = () => {
    setFormData({
      category: '',
      make: '',
      model: '',
      variants: [],
      newVariant: '',
    });
    setIsAdding(false);
    setEditingItem(null);
  };

  const filteredItems = vehicleDataItems.filter(item => {
    const matchesSearch =
      item.make.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.model.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.variants.some(v => v.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesCategory = !selectedCategory || item.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-orange-500"></div>
        <span className="ml-2">Loading vehicle data...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Vehicle Filter Management</h2>
          <p className="text-gray-600">Manage vehicle categories, makes, models, and variants</p>
        </div>
        <button
          onClick={() => setIsAdding(true)}
          className="flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-white hover:bg-orange-700"
        >
          <span>+</span>
          Add Vehicle Data
        </button>
      </div>

      {/* Error Message */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-red-800">{error}</p>
        </div>
      )}

      {/* Search and Filter */}
      <div className="flex gap-4">
        <div className="flex-1">
          <input
            type="text"
            placeholder="Search makes, models, or variants..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>
        <select
          value={selectedCategory}
          onChange={e => setSelectedCategory(e.target.value)}
          className="rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
        >
          <option value="">All Categories</option>
          {Object.values(VehicleCategory).map(category => (
            <option key={category} value={category}>
              {category.replace('-', ' ').toUpperCase()}
            </option>
          ))}
        </select>
      </div>

      {/* Add/Edit Form */}
      {isAdding && (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <h3 className="mb-4 text-lg font-semibold">
            {editingItem ? 'Edit Vehicle Data' : 'Add New Vehicle Data'}
          </h3>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Category</label>
                <select
                  value={formData.category}
                  onChange={e => setFormData(prev => ({ ...prev, category: e.target.value }))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  required
                >
                  <option value="">Select Category</option>
                  {Object.values(VehicleCategory).map(category => (
                    <option key={category} value={category}>
                      {category.replace('-', ' ').toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Make</label>
                <input
                  type="text"
                  value={formData.make}
                  onChange={e => setFormData(prev => ({ ...prev, make: e.target.value }))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  placeholder="e.g., Maruti Suzuki"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Model</label>
                <input
                  type="text"
                  value={formData.model}
                  onChange={e => setFormData(prev => ({ ...prev, model: e.target.value }))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  placeholder="e.g., Swift"
                  required
                />
              </div>
            </div>

            {/* Variants */}
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">Variants</label>
              <div className="mb-2 flex gap-2">
                <input
                  type="text"
                  value={formData.newVariant}
                  onChange={e => setFormData(prev => ({ ...prev, newVariant: e.target.value }))}
                  className="flex-1 rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  placeholder="Add variant (e.g., LXi, VXi)"
                  onKeyPress={e => e.key === 'Enter' && (e.preventDefault(), handleAddVariant())}
                />
                <button
                  type="button"
                  onClick={handleAddVariant}
                  className="rounded-lg bg-gray-600 px-4 py-2 text-white hover:bg-gray-700"
                >
                  Add
                </button>
              </div>

              {formData.variants.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {formData.variants.map((variant, index) => (
                    <span
                      key={index}
                      className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-3 py-1 text-sm text-orange-800"
                    >
                      {variant}
                      <button
                        type="button"
                        onClick={() => handleRemoveVariant(index)}
                        className="ml-1 text-orange-600 hover:text-orange-800"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-white hover:bg-orange-700"
              >
                {editingItem ? 'Update' : 'Add'} Vehicle Data
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg bg-gray-300 px-4 py-2 text-gray-700 hover:bg-gray-400"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Vehicle Data List */}
      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                  Category
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                  Make
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                  Model
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                  Variants
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {filteredItems.map((item, index) => (
                <tr key={index} className="hover:bg-gray-50">
                  <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-gray-900">
                    {item.category.replace('-', ' ').toUpperCase()}
                  </td>
                  <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-900">{item.make}</td>
                  <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-900">
                    {item.model}
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-900">
                    <div className="flex flex-wrap gap-1">
                      {item.variants.slice(0, 3).map((variant, idx) => (
                        <span
                          key={idx}
                          className="inline-flex rounded bg-gray-100 px-2 py-1 text-xs text-gray-800"
                        >
                          {variant}
                        </span>
                      ))}
                      {item.variants.length > 3 && (
                        <span className="text-xs text-gray-500">
                          +{item.variants.length - 3} more
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-6 py-4 text-sm font-medium">
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleEdit(item)}
                        className="text-orange-600 hover:text-orange-900"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDelete(item)}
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

        {filteredItems.length === 0 && (
          <div className="py-8 text-center text-gray-500">
            {searchTerm || selectedCategory
              ? 'No matching vehicle data found'
              : 'No vehicle data available'}
          </div>
        )}
      </div>
    </div>
  );
});

VehicleFilterManagement.displayName = 'VehicleFilterManagement';

export default VehicleFilterManagement;
