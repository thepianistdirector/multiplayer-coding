import { expect, test } from 'vitest';
import {
  CROWDFUNDING_REQUIREMENT,
  CROWDFUNDING_STATE,
  REPOSITORY_NOT_RECORDED,
  campaignLabel,
  isPublicCampaign,
  isPublicProject,
  kindLabel,
  licenseLabel,
  participationLabel,
  visibilityLabel,
  type ProjectFacts,
} from '../components/tanduna/labels';

const KINDS = ['OPEN_SOURCE', 'COMMUNITY_JAM', 'PRIVATE_COMMERCIAL'];
const VISIBILITIES = ['PUBLIC', 'UNLISTED', 'PRIVATE'];

function facts(kind: string, visibility: string): ProjectFacts {
  return { kind, visibility };
}

test('public visibility is a visibility fact for every kind, and the earlier helper name reads the same fact', () => {
  for (const kind of KINDS) {
    const project = facts(kind, 'PUBLIC');
    expect(isPublicProject(project)).toBe(true);
    expect(isPublicCampaign(project)).toBe(true);
  }
  expect(isPublicProject(facts('OPEN_SOURCE', 'UNLISTED'))).toBe(false);
  expect(isPublicProject(facts('OPEN_SOURCE', 'PRIVATE'))).toBe(false);
});

test('no helper presents a public project as a campaign; visibility words stay plain', () => {
  for (const visibility of VISIBILITIES) {
    const project = facts('OPEN_SOURCE', visibility);
    expect(campaignLabel(project)).toBe(visibilityLabel(visibility));
    expect(campaignLabel(project)).not.toMatch(/campaign/i);
  }
  expect(visibilityLabel('PUBLIC')).toBe('Public');
  expect(visibilityLabel('UNLISTED')).toBe('Unlisted');
  expect(visibilityLabel('PRIVATE')).toBe('Private');
});

test('kind is labelled independently of visibility and never as a price or eligibility', () => {
  expect(kindLabel('OPEN_SOURCE')).toBe('Open source');
  expect(kindLabel('COMMUNITY_JAM')).toBe('Community jam');
  expect(kindLabel('PRIVATE_COMMERCIAL')).toBe('Commercial');
  for (const kind of KINDS) {
    expect(kindLabel(kind)).not.toMatch(/free|paid|\$|ready|eligible/i);
  }
});

test('participation is free for a public project and by membership or invitation otherwise, with no plan or price', () => {
  const publicWording = participationLabel(facts('OPEN_SOURCE', 'PUBLIC'));
  expect(publicWording).toBe('Free to join, discuss and vote');
  expect(participationLabel(facts('COMMUNITY_JAM', 'PUBLIC'))).toBe(publicWording);
  expect(participationLabel(facts('PRIVATE_COMMERCIAL', 'PUBLIC'))).toBe(publicWording);

  for (const visibility of ['UNLISTED', 'PRIVATE']) {
    const wording = participationLabel(facts('OPEN_SOURCE', visibility));
    expect(wording).toBe('Members and invited people');
    expect(wording).not.toMatch(/paid|plan|price|\$/i);
  }
});

test('the declared license is shown exactly as saved, and its absence is stated rather than inferred', () => {
  expect(licenseLabel('MIT')).toBe('MIT');
  expect(licenseLabel('Apache-2.0')).toBe('Apache-2.0');
  expect(licenseLabel(' GPL-3.0-only ')).toBe('GPL-3.0-only');
  expect(licenseLabel(null)).toBe('Not declared');
  expect(licenseLabel(undefined)).toBe('Not declared');
  expect(licenseLabel('   ')).toBe('Not declared');
});

test('token crowdfunding reads as in preparation with the open-source and public-GitHub requirement, never as ready', () => {
  expect(CROWDFUNDING_STATE).toBe('In preparation');
  expect(CROWDFUNDING_REQUIREMENT).toMatch(/open-source license/);
  expect(CROWDFUNDING_REQUIREMENT).toMatch(/public GitHub repository/);
  expect(CROWDFUNDING_REQUIREMENT).toMatch(/confirmed by the maintainers/);
  // Confirmation is what is missing; a declared license shown beside this line is not denied.
  expect(CROWDFUNDING_REQUIREMENT).toMatch(/Public repository and repository license confirmation are not recorded here yet/);
  expect(CROWDFUNDING_REQUIREMENT).not.toMatch(/neither|no license|not declared/i);
  expect(CROWDFUNDING_REQUIREMENT).not.toMatch(/ready|eligible|verified|open now/i);
  expect(REPOSITORY_NOT_RECORDED).toBe('Not recorded');
});

test('no project fact helper produces campaign, free-for-open-source, paid-private or readiness wording', () => {
  const outputs: string[] = [];
  for (const visibility of VISIBILITIES) {
    for (const kind of KINDS) {
      const project = facts(kind, visibility);
      outputs.push(campaignLabel(project), participationLabel(project), kindLabel(kind));
    }
  }
  for (const output of outputs) {
    expect(output).not.toMatch(/campaign/i);
    expect(output).not.toMatch(/free for open source/i);
    expect(output).not.toMatch(/paid|pricing/i);
    expect(output).not.toMatch(/ready|eligible|funded|funding/i);
  }
});
