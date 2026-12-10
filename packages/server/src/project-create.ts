import { type Project } from './models.js';

export interface CreateProjectFields {
  name: string;
  slug: string;
  tagline: string;
  descriptionMarkdown: string;
  visibility: Project['visibility'];
  kind: Project['kind'];
  licenseSpdx?: string | null;
  organizationId?: string | null;
  category?: string;
}
