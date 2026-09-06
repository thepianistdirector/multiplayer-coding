import { mediaPreviewUrl, type ProjectMedia } from '../../lib/project-media-form';
import { Tag } from './Tag';

/**
 * A project's images as the owner arranged them: the first as the cover, the
 * rest in a plain responsive grid. Each image carries its own alt text and
 * caption; a concept reference is labelled as such and nothing is presented as
 * a screenshot or wrapped in a device frame. Every image links to the file
 * itself for a closer look. Renders nothing when there are no images, so the
 * page can fall back to its generated cover.
 *
 * `omitCover` leaves the first image out, for a page that already shows it as
 * its hero cover; only the remaining images are rendered, or nothing when the
 * cover was the only image.
 */
export function ProjectMediaGallery({
  images,
  projectName,
  omitCover = false,
}: {
  images: ProjectMedia[];
  projectName: string;
  omitCover?: boolean;
}) {
  const [cover, ...rest] = images;
  if (!cover) return null;
  if (omitCover && rest.length === 0) return null;
  const count = images.length;
  return (
    <section aria-label={omitCover ? `${projectName} images beyond the cover` : `${projectName} images`} className="grid min-w-0 gap-4">
      {!omitCover ? (
        <figure className="m-0 grid min-w-0 gap-2">
          <a
            href={mediaPreviewUrl(cover.id)}
            target="_blank"
            rel="noreferrer"
            className="block overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
            aria-label={`Open the cover image at full size in a new tab: ${cover.altText}`}
          >
            <img
              src={mediaPreviewUrl(cover.id)}
              alt={cover.altText}
              className="block h-auto w-full"
              style={{ maxHeight: 520, objectFit: 'contain' }}
              loading="eager"
              decoding="async"
            />
          </a>
          <Caption image={cover} />
        </figure>
      ) : null}
      {rest.length > 0 ? (
        <ul
          className="m-0 grid list-none gap-3 p-0"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}
          aria-label={`${count - 1} more ${count - 1 === 1 ? 'image' : 'images'}`}
        >
          {rest.map((image, index) => (
            <li key={image.id} className="min-w-0">
              <figure className="m-0 grid min-w-0 gap-1.5">
                <a
                  href={mediaPreviewUrl(image.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="block overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                  aria-label={`Open image ${index + 2} at full size in a new tab: ${image.altText}`}
                >
                  <img
                    src={mediaPreviewUrl(image.id)}
                    alt={image.altText}
                    className="block h-auto w-full"
                    style={{ aspectRatio: '4 / 3', objectFit: 'cover' }}
                    loading="lazy"
                    decoding="async"
                  />
                </a>
                <Caption image={image} small />
              </figure>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Caption({ image, small = false }: { image: ProjectMedia; small?: boolean }) {
  const caption = image.caption.trim();
  if (!caption && !image.isReference) return null;
  return (
    <figcaption
      className={
        small
          ? 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-[1.45] text-[var(--text-muted)]'
          : 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-[1.5] text-[var(--text-secondary)]'
      }
    >
      {image.isReference ? (
        <Tag tone="muted" dot={false}>
          Concept reference
        </Tag>
      ) : null}
      {caption ? <span className="min-w-0 [overflow-wrap:anywhere]">{caption}</span> : null}
    </figcaption>
  );
}
