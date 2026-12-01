import React from 'react';

/** Shared image bubble for chat (mobile inbox, inline chat, floating widget). */
export function ChatMessageImage({ src, className = '' }: { src: string; className?: string }) {
  if (!src?.trim()) return null;
  return (
    <a
      href={src}
      target="_blank"
      rel="noopener noreferrer"
      className={`block max-w-[min(100%,280px)] overflow-hidden rounded-xl ${className}`}
    >
      <img
        src={src}
        alt="Shared photo"
        className="max-h-60 w-full bg-black/5 object-cover"
        loading="lazy"
        decoding="async"
      />
    </a>
  );
}
