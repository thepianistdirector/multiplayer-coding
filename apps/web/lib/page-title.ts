import type { Metadata } from 'next';
import type { AppContract } from '@multiplayer/server';
import { getApp } from './app-instance';

export const pageTitle = (...parts: string[]): string => [...parts, 'Tanduna'].join(' · ');

/**
 * Metadata is read as an anonymous visitor, so a browser tab or a link preview never names
 * what the public cannot open. A read that fails leaves the site's own title.
 */
export async function publicMetadata(read: (app: AppContract) => Promise<Metadata>): Promise<Metadata> {
  try {
    return await read(await getApp());
  } catch {
    return {};
  }
}

/**
 * The title of a project section whose page sits beside its layout, where the layout's title
 * template does not reach.
 */
export async function projectSectionMetadata(section: string, projectSlug: string): Promise<Metadata> {
  const { title } = await publicMetadata(async (app) => ({
    title: pageTitle(section, (await app.getPublicProject(projectSlug, null)).name),
  }));
  return { title: title ?? pageTitle(section) };
}
