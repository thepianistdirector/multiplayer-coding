import Link from 'next/link';
import type { ProjectMedia } from '../../lib/project-media-form';
import { Empty } from './Empty';
import { Bar, ContentTitle } from './LocationBar';
import { ProjectImagesForm } from './ProjectImagesForm';
import { ProjectMediaGallery } from './ProjectMediaGallery';

export interface ProjectImagesPresentationProps {
  project: { slug: string; name: string };
  /** The saved gallery as the page read it, in its order; the first image is the cover. */
  images: ProjectMedia[];
  /** Whether this viewer currently holds the project configure capability. */
  canEdit: boolean;
  /**
   * True when the person arrived here after a project creation whose submitted
   * image details could not be confirmed: the saved gallery differed from what
   * was submitted, or could not be read back. The project exists; the saved
   * gallery is reviewed here before any earlier edits are applied.
   */
  creationRecovered?: boolean;
  /**
   * The exact actor-bound new-project draft key, supplied by the server route
   * only for the current actor on the recovery query. The gallery form reads the
   * kept creation draft under it and offers the intended image words and order.
   */
  creationDraftKey?: string;
  /**
   * The project list of the organization the persisted project belongs to, when
   * the server route verified that organization. Offered as the way back after an
   * organization creation whose image details need recovery here.
   */
  organizationProjectsHref?: string;
}

/**
 * The gallery page of one project. With the configure capability it hosts the
 * gallery editor; without it the saved gallery is shown read-only with the way
 * back. The server route decides both the read and the capability.
 */
export function ProjectImagesPresentation({
  project,
  images,
  canEdit,
  creationRecovered = false,
  creationDraftKey,
  organizationProjectsHref,
}: ProjectImagesPresentationProps) {
  const projectHref = `/p/${project.slug}`;
  const back = (
    <>
      {organizationProjectsHref ? (
        <Link href={organizationProjectsHref} className="td-btn td-btn-ghost td-btn-sm">
          Back
        </Link>
      ) : null}
      <Link href={projectHref} className="td-btn td-btn-ghost td-btn-sm">
        Back to project
      </Link>
    </>
  );
  return (
    <>
      <Bar crumbs={[{ label: project.name, href: projectHref }, { label: 'Images' }]} actions={back} />
      <main className="td-content td-content-wide">
        <ContentTitle
          title="Images"
          sub={
            canEdit
              ? `${project.name} · up to six images for the project page. The first is the cover.`
              : `${project.name} · the saved gallery, as shown on the project page.`
          }
        />
        {creationRecovered ? (
          <div role="status" className="td-notice mt-6" data-tone="success">
            <p className="font-medium text-[var(--text-primary)]">The project exists.</p>
            <p>
              The submitted image details could not be confirmed: the saved gallery may differ from what was
              submitted, or it could not be read back at the time. What is saved now is shown in the editor below.
              Review it first. If the entered details are still on this device, they are listed above the editor and can
              be used there, then saved.
            </p>
          </div>
        ) : null}
        {canEdit ? (
          <ProjectImagesForm
            projectSlug={project.slug}
            initialImages={images}
            {...(creationDraftKey ? { creationDraftKey } : {})}
          />
        ) : (
          <div className="mt-6 grid gap-6">
            <Empty
              align="start"
              title="Editing images is not available to you here."
              body="Changing the gallery needs the project configure permission. What is saved is shown below and on the project page."
              actions={
                <Link href={projectHref} className="td-btn td-btn-sm">
                  Back to project
                </Link>
              }
            />
            {images.length > 0 ? <ProjectMediaGallery images={images} projectName={project.name} /> : null}
          </div>
        )}
      </main>
    </>
  );
}
