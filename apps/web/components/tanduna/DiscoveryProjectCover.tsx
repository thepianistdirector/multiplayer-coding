'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { mediaPreviewUrl, type ProjectMedia } from '../../lib/project-media-form';
import styles from './DiscoveryCampaigns.module.css';

export type DiscoveryMedia = Pick<ProjectMedia, 'id' | 'altText' | 'isReference'> & Partial<Pick<ProjectMedia, 'caption'>>;

/**
 * The cover the maintainers chose for a project, on the Explore page. The
 * picture is shown with its own alt text and caption, and marked as a concept
 * reference only when they marked it so; an ordinary uploaded image gets no
 * claim about how it was made or what it shows.
 *
 * If the browser cannot load the image after its record was read, the given
 * fallback (the project's earlier generated or decorative cover) takes its
 * place with a short "unavailable" status, so a broken picture is never shown
 * as if it had loaded. The failure is remembered per media id: a different
 * cover on the next client navigation is tried afresh, and nothing here
 * refetches on its own.
 *
 * A server-rendered image can fail before React attaches, and that error event
 * is never seen by `onError`. So on attach the actual element is inspected: an
 * image that is complete with no natural width, for the source this component
 * asked for, has already failed and gets the same fallback. An image still
 * loading is not complete and is left alone; its later outcome reaches
 * `onError` or simply shows.
 */
export function DiscoveryProjectCover({
  media,
  priority = false,
  showCaption = false,
  fallback,
}: {
  media: DiscoveryMedia;
  /** Load eagerly, for the featured stage. */
  priority?: boolean;
  /** Show the saved caption as a strip under the picture; cards leave it out. */
  showCaption?: boolean;
  /** What to show instead when the image cannot be served. */
  fallback: ReactNode;
}) {
  const [failedId, setFailedId] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const placeholder = useRef<HTMLSpanElement>(null);
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const load = priority || requestedId === media.id;
  const failed = failedId === media.id;
  const src = mediaPreviewUrl(media.id);

  // Browser lazy loading alone can start several rows of large originals.
  // Keep the first cover eager. Start the others about one mobile card ahead.
  useEffect(() => {
    if (load || !placeholder.current) return;
    if (typeof IntersectionObserver !== 'function') {
      setRequestedId(media.id);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setRequestedId(media.id);
    }, { rootMargin: '320px 0px' });
    observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [load, media.id]);

  // Catch a failure that happened before hydration: the browser has already
  // finished with this source and got no picture. Read once per media id.
  useEffect(() => {
    const image = imageRef.current;
    if (!image || !image.complete || image.naturalWidth > 0) return;
    // Only the source this component asked for counts; anything else is not this cover's failure.
    const asked = new URL(src, window.location.href).href;
    const current = image.currentSrc || image.src;
    if (current !== asked) return;
    setFailedId(media.id);
  }, [load, media.id, src]);

  if (failed) {
    return (
      <>
        {fallback}
        <span className={styles.coverStatus} role="status">
          Cover image unavailable
        </span>
      </>
    );
  }
  const caption = media.caption?.trim();
  const picture = (
    <img
      key={media.id}
      ref={imageRef}
      className={styles.coverImage}
      src={src}
      alt={media.altText}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onError={() => setFailedId(media.id)}
    />
  );
  return (
    <>
      {load ? picture : (
        <span ref={placeholder} className={styles.coverImage} role="img" aria-label={media.altText}>
          <noscript>{picture}</noscript>
        </span>
      )}
      {media.isReference ? <span className={styles.coverNote}>Concept reference</span> : null}
      {showCaption && caption ? <span className={styles.coverCaption}>{caption}</span> : null}
    </>
  );
}
