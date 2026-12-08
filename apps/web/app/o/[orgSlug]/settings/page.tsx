import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ORGANIZATION_DETAILS_LIMITS } from '@multiplayer/server';
import { SiteFrame } from '../../../../components/tanduna/Frame';
import { Icon } from '../../../../components/tanduna/Icon';
import { ContentTitle } from '../../../../components/tanduna/LocationBar';
import { OrganizationSettingsForm } from '../../../../components/tanduna/OrganizationSettingsForm';
import { requireActor } from '../../../../lib/actor';
import { loadOrgWorkspace } from '../../../../lib/load-org';
import {
  fromOrganization,
  isOrganizationOwner,
  organizationPath,
} from '../../../../lib/organization-settings-form';
import { readOrganizationAction, saveOrganizationAction } from './actions';

/**
 * Owner-only. Anyone else, member or stranger, gets the same not-found answer the
 * organization routes give for anything they may not see, so the page neither
 * confirms the organization exists nor who owns it. The server repeats the owner
 * check on every save; this gate only decides whether to render the form.
 */
export default async function OrgSettingsPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const user = await requireActor();
  const { org, members } = await loadOrgWorkspace(orgSlug);
  if (!isOrganizationOwner(members, user.id)) notFound();
  const viewer = { displayName: user.displayName, username: user.username };

  return (
    <SiteFrame viewer={viewer} footer={false}>
      <main className="td-page">
        <nav aria-label="Breadcrumb">
          {/* The current item keeps its natural width so a long name truncates within what remains, not past the viewport. */}
          <ol className="td-crumbs -ml-1.5">
            <li className="min-w-0 flex-auto">
              <Link href={organizationPath(org.slug)} title={org.name}>
                {org.name}
              </Link>
            </li>
            <li className="!flex-none">
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
              <span className="td-crumb-current" aria-current="page">
                Settings
              </span>
            </li>
          </ol>
        </nav>

        <div className="mt-4">
          <ContentTitle title="Settings" sub={<span className="font-mono">/o/{org.slug}</span>} />
        </div>

        <div className="td-content-narrow">
          <OrganizationSettingsForm
            action={saveOrganizationAction}
            reload={readOrganizationAction}
            slug={org.slug}
            initial={fromOrganization(org)}
            limits={{ ...ORGANIZATION_DETAILS_LIMITS }}
          />
        </div>
      </main>
    </SiteFrame>
  );
}
