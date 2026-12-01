import React, { useState, useEffect, memo } from 'react';
import { ModalBackdrop } from './primitives/Pressable';

interface KeyboardShortcutsHelpProps {
  isOpen: boolean;
  onClose: () => void;
}

interface Shortcut {
  keys: string[];
  description: string;
  category: string;
}

const KeyboardShortcutsHelp: React.FC<KeyboardShortcutsHelpProps> = memo(({ isOpen, onClose }) => {
  const [activeCategory, setActiveCategory] = useState<string>('navigation');

  const shortcuts: Shortcut[] = [
    // Navigation
    { keys: ['⌘', 'K'], description: 'Open Command Palette', category: 'navigation' },
    { keys: ['Esc'], description: 'Close Command Palette / Modals', category: 'navigation' },
    { keys: ['/', 'F'], description: 'Focus Search', category: 'navigation' },

    // Dashboard (Seller)
    { keys: ['⌘', 'N'], description: 'New Listing', category: 'dashboard' },
    { keys: ['⌘', 'E'], description: 'Export Data', category: 'dashboard' },
    { keys: ['⌘', 'F'], description: 'Find in Listings', category: 'dashboard' },

    // General
    { keys: ['?'], description: 'Show Keyboard Shortcuts', category: 'general' },
    { keys: ['⌘', '/'], description: 'Show Keyboard Shortcuts', category: 'general' },
  ];

  const categories = Array.from(new Set(shortcuts.map(s => s.category)));

  const filteredShortcuts = shortcuts.filter(s => s.category === activeCategory);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <ModalBackdrop
      onClose={onClose}
      className="fixed inset-0 z-[1300] flex items-center justify-center p-4"
      backdropClassName="absolute inset-0 bg-black/70 backdrop-blur-sm"
    >
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-200 p-6">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">Keyboard Shortcuts</h2>
            <p className="mt-1 text-sm text-gray-500">Website-only features</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 transition-colors hover:bg-gray-100"
            aria-label="Close"
          >
            <svg
              className="h-6 w-6 text-gray-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* Category Tabs */}
          <div className="mb-6 flex gap-2 border-b border-gray-200">
            {categories.map(category => (
              <button
                key={category}
                onClick={() => setActiveCategory(category)}
                className={`px-4 py-2 text-sm font-medium transition-colors ${
                  activeCategory === category
                    ? 'border-b-2 border-blue-600 text-blue-600'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {category.charAt(0).toUpperCase() + category.slice(1)}
              </button>
            ))}
          </div>

          {/* Shortcuts List */}
          <div className="space-y-4">
            {filteredShortcuts.map((shortcut, index) => (
              <div
                key={index}
                className="flex items-center justify-between rounded-lg bg-gray-50 p-4"
              >
                <span className="text-gray-700">{shortcut.description}</span>
                <div className="flex items-center gap-1">
                  {shortcut.keys.map((key, keyIndex) => (
                    <React.Fragment key={keyIndex}>
                      <kbd className="rounded border border-gray-300 bg-white px-2.5 py-1.5 font-mono text-sm text-gray-700 shadow-sm">
                        {key}
                      </kbd>
                      {keyIndex < shortcut.keys.length - 1 && (
                        <span className="mx-1 text-gray-400">+</span>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Footer Note */}
          <div className="mt-6 rounded-lg border border-blue-200 bg-blue-50 p-4">
            <p className="text-sm text-blue-800">
              <strong>Note:</strong> These shortcuts are only available on the website version, not
              in the mobile app.
            </p>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
});

KeyboardShortcutsHelp.displayName = 'KeyboardShortcutsHelp';

export default KeyboardShortcutsHelp;
