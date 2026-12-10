import type { IconName } from './Icon';

/**
 * The public guide, as data. Every action links to a route that exists in this
 * app; every "upcoming" step says so in its own words, and every "beta" step
 * says what is verified and what is not. Wording follows the product decisions
 * in docs/product: free reading and joining; briefs are instructions, not
 * reservations; maintainers review on GitHub; GitHub sign-in identifies a person
 * and connects no repository.
 */

export type GuideSlug =
  | 'your-first-hour'
  | 'support-a-project'
  | 'start-a-project'
  | 'work-with-your-agent'
  | 'connect-through-mcp';

export type GuideStep = {
  title: string;
  body: string;
  /** One internal route the step points at. */
  action?: { label: string; href: string };
  /** Further internal routes for other situations the step names, shown as quiet links. */
  secondaryActions?: { label: string; href: string }[];
  /** A caveat shown under the step in muted type. */
  note?: string;
  /** Planned behaviour, labelled Upcoming; the body says what does not work yet. */
  upcoming?: boolean;
  /** Implemented and usable, labelled Beta; the body says what is still unconfirmed. */
  beta?: boolean;
};

export type GuideExtra = 'mcp-setup' | 'creator-plans' | 'prepared-projects';

export type GuideSectionData = {
  slug: GuideSlug;
  title: string;
  /** One sentence for cards and the overview. */
  short: string;
  lede: string;
  icon: IconName;
  /** "Before you start" list. */
  needs: string[];
  steps: GuideStep[];
  /** "What this does not do" list: the honest limits of the flow. */
  limits: string[];
  extra?: GuideExtra;
};

/** The GitHub clarification, in the words used wherever a repository is mentioned. */
export const GITHUB_IDENTITY_NOTE =
  'Signing in with GitHub identifies you. A separate GitHub App authorization and installation lets you select a public repository you own or administer for a project. Once a repository is connected, the Gauntlet checks pull requests that name a quest; repository sync and review inside Tanduna remain upcoming.';

export const GUIDE_SECTIONS: readonly GuideSectionData[] = [
  {
    slug: 'your-first-hour',
    title: 'Your first hour',
    short: 'From a new account to a pull request that passed the Gauntlet, one page and one button at a time.',
    lede: 'Ten steps, in order. Each names the page, button or command it uses. Your agent runs on your machine with your own login.',
    icon: 'flag',
    needs: [
      'A GitHub account.',
      'A coding agent you already use, such as Codex or Claude Code.',
      'About an hour for a small quest.',
    ],
    steps: [
      {
        title: 'Create your account',
        body: 'Open Create your Tanduna account, sign up, then choose your Tanduna username. Members see it on your claims. Open your pull request with the GitHub account you link in the next step.',
        action: { label: 'Create your account', href: '/auth/sign-up' },
      },
      {
        title: 'Link your GitHub account',
        body: 'In Profile settings, choose Link GitHub account. The Gauntlet bounces a pull request whose GitHub author is not the account linked to the claim.',
        action: { label: 'Profile settings', href: '/app/settings/profile' },
      },
      {
        title: 'Connect your agent (optional)',
        body: 'On a quest page, Copy setup for my agent copies the setup text; paste it into Codex or Claude Code. It tells your agent how to connect to Tanduna’s MCP tools, which read briefs and claim quests. You can skip this and work from the downloaded brief.',
        action: { label: 'Connect through MCP', href: '/guide/connect-through-mcp' },
      },
      {
        title: 'Pick a quest',
        body: 'Open the quest board and choose a Ready quest. Its page shows the goal, the acceptance criteria, the files the agent may touch and the commands that prove the result.',
        action: { label: 'Open the quest board', href: '/quests' },
      },
      {
        title: 'Claim it',
        body: 'At the top of the quest page, choose Claim this quest, or Join the project and claim if you are not a member yet. If you stop, Release this quest gives it back.',
      },
      {
        title: 'Download the brief',
        body: 'Choose Copy for my agent on the quest page and paste the brief into your agent, or have a connected agent call tanduna.quests.get. The brief starts nothing on its own.',
      },
      {
        title: 'Build it on your machine',
        body: 'Check out the repository and base commit the brief names. If the brief reports either as missing, ask a maintainer in an issue on the repository before you start. Keep changes inside the allowed paths and out of the excluded ones, and run every command listed under the quest’s proof commands before you push.',
      },
      {
        title: 'Open the pull request',
        body: 'Push the branch the quest page names (it looks like quest/1a2b3c4d), or add a line “Quest: <quest link>” to the description, then open the pull request on GitHub.',
      },
      {
        title: 'Read the Gauntlet check',
        body: 'The Tanduna Gauntlet check appears on the pull request. It passes when you hold the claim, your linked GitHub account opened the pull request, every change stays inside the allowed paths and out of the excluded ones, and any CI checks reported on the commit finish without a failure. If it bounces, fix what it names and push again. Your home page shows each quest you hold with its latest verdict.',
        action: { label: 'Your quests', href: '/app' },
      },
      {
        title: 'Get reviewed and merged',
        body: 'A maintainer reviews on GitHub. Once the pull request is merged with the Gauntlet passed, the quest appears in the Record on your public profile.',
      },
    ],
    limits: [
      'An agent setup checker is not built yet; Copy setup for my agent and the MCP guide are the way to connect today.',
      'Tanduna never receives your agent’s API keys, subscription or browser session.',
      'A claim coordinates work. It does not start an agent run or reserve compute.',
    ],
  },
  {
    slug: 'support-a-project',
    title: 'Support a project',
    short: 'Find an open-source project, read its plan, join for free and take a quest.',
    lede:
      'Supporting a project on Tanduna means joining it, following its plan and, if you build software, taking one of its quests. It costs nothing and commits you to nothing.',
    icon: 'compass',
    needs: [
      'Nothing, to read. Public projects, their stories and quests are open to everyone.',
      'An account, to join or claim a quest.',
    ],
    steps: [
      {
        title: 'Browse public projects',
        body: 'Explore lists every public project with its kind and declared license. Filter by kind or category, or search by name.',
        action: { label: 'Explore projects', href: '/projects' },
      },
      {
        title: 'Read the project page',
        body: 'A project’s public page carries its story, how you can help, the maintainers and the quests planned so far.',
        note: 'Public visibility on Tanduna is only visibility. It is not a license and does not mean a campaign is open.',
      },
      {
        title: 'Create an account and join',
        body: 'Join for free from the project page, or just claim a quest: claiming a public quest joins you.',
        action: { label: 'Create an account', href: '/auth/sign-up' },
      },
      {
        title: 'Take a quest with your agent',
        body: 'If you build software, the most direct support is a quest: read its brief, do the work with your own coding agent, and open a pull request for the maintainer to review.',
        action: { label: 'Work with your agent', href: '/guide/work-with-your-agent' },
      },
    ],
    limits: [
      'Joining does not commit you to work, payment or a schedule.',
      'Reading and joining are free, during beta and after it.',
      GITHUB_IDENTITY_NOTE,
    ],
    extra: 'prepared-projects',
  },
  {
    slug: 'start-a-project',
    title: 'Start a project',
    short: 'Publish quests that people can claim and build with their agents.',
    lede:
      'A Tanduna project is a living plan: a story, quests with acceptance criteria, and review of what comes back. During beta, creating public and private projects is free and unlimited, and it starts no plan.',
    icon: 'compose',
    needs: [
      'An account.',
      'A GitHub repository you own, or an organization repository where you are an admin, with the Tanduna GitHub App installed on that account. A public project needs a public repository; an unlisted or private project may use either.',
      'A name, a one-line tagline, and the story: what you are building and why it matters.',
    ],
    steps: [
      {
        title: 'Authorize GitHub and choose the repository',
        body: 'New project starts with the repository. Choose who can see the project, then authorize GitHub so the Tanduna GitHub App can list the repositories you own or administer, and pick one. Only a public repository qualifies for a public project. Tanduna confirms your choice with GitHub before the details open; a choice lasts a short while, and Reload choices lists them again after GitHub returns you or a choice expires.',
        action: { label: 'New project', href: '/app/projects/new' },
        note: 'Signing in with GitHub alone lists nothing; the App authorization does. Repositories where you can only read or push are not offered.',
      },
      {
        title: 'Fill in the details',
        body: 'Give the project a name and an address (the address follows the name until you edit it), a one-line tagline and the kind of work. Optionally add the description, a category and a license. The description becomes the story on the public page; Markdown headings become section labels.',
        note: 'Free to create. Nothing is charged, no plan starts and no campaign is published.',
      },
      {
        title: 'Add images, if you want',
        body: 'Up to six still images in PNG, JPEG or WebP, each up to 3 MiB and 8 MiB together. They upload one at a time; the first is the cover, and each needs alt text before the project is created. Reload uploaded images lists what the server already holds if an upload answer was lost or the page was reloaded.',
      },
      {
        title: 'Create the project',
        body: 'Creating runs a final check on the server: the repository choice is confirmed again and the address must be free. If something is refused, your entries stay in the form, and they are kept while you go to GitHub and back. If the connection drops before an answer, reload the choices and check your projects before trying again, because the first attempt may have succeeded.',
      },
      {
        title: 'Post your quests',
        body: 'Open Quests and choose New quest. Write the goal, the acceptance criteria, the files a change may touch and the command that proves it works. Publish it, or save it as a draft that only maintainers see.',
        note: 'Record the repository and base commit the work needs. The brief shows any field you leave empty.',
      },
      {
        title: 'Publish the code under an open-source license',
        body: 'Use a public GitHub repository with an established open-source license, so contributors know what they may do with the code.',
      },
      {
        title: 'Check the repository connection',
        body: 'The repository chosen at creation is recorded with the project. Project overview shows the GitHub repository connection status. To change it when the Tanduna GitHub App is configured, choose Find my repositories, authorize GitHub and select a public repository you own, or an organization repository where you are an admin. Repositories where you can only push are not offered. Use Missing a repository? to add a repository to the App installation, then find repositories again. A repository is connected only after selection is saved; GitHub sign-in alone does not connect it. Once it is connected, the Gauntlet checks every pull request that names one of the project’s quests and posts its verdict on GitHub.',
        note: 'If repository connection is unavailable, keep working on GitHub and try again once Tanduna’s connector is configured. You do not need to create an App or provide credentials.',
      },
      {
        title: 'Review what comes back',
        body: 'Contributors open pull requests on GitHub that name a quest. The Gauntlet runs on each one and posts a check: link, claim, allowed paths, size and CI. A pull request that fails it is bounced before you review. Pull requests that name no quest are ignored unless you choose Require a quest on the project overview. You review and merge on GitHub; the quest page shows recent linked pull requests and their verdicts.',
      },
    ],
    limits: [
      'Creating a project publishes no campaign, starts no plan and charges nothing.',
      'During beta, everyone may create unlimited public and private projects for free. Public projects created during beta stay free after it. Nothing is charged during beta.',
      'Tanduna does not host code. GitHub remains the record of branches, commits, pull requests, checks and releases.',
    ],
    extra: 'creator-plans',
  },
  {
    slug: 'work-with-your-agent',
    title: 'Work with your agent',
    short: 'Take a quest, hand its brief to the coding agent you already use, and deliver through GitHub.',
    lede:
      'Quests are the unit of work. Each has a saved objective, instructions, acceptance criteria, scope and proof commands. You bring the agent and the compute; a maintainer reviews the result on GitHub.',
    icon: 'bolt',
    needs: [
      'A coding agent you already use, such as Codex or Claude Code, running in your own environment with your own provider account.',
      'A GitHub account.',
      'The repository and base commit recorded in the quest’s saved brief. Where the brief reports them as missing, ask a maintainer in an issue on the repository before starting.',
      'An account is optional for reading quests and downloading briefs. You need one to claim a quest.',
    ],
    steps: [
      {
        title: 'Find a quest',
        body: 'Open a project from Explore, then its quest list. Check the publication label and saved instructions before starting. Published Ready and Backlog quests can be claimed to coordinate work. Legacy quests are explicitly unreviewed; draft plans await publication.',
        action: { label: 'Explore projects', href: '/projects' },
      },
      {
        title: 'Read the brief on the quest page',
        body: 'The public quest page shows the objective, work instructions, acceptance criteria, the recorded repository and base commit, allowed and excluded paths, and the proof commands. Each repository and scope field reads as configured or missing. Where something you need is missing, ask a maintainer in an issue on the repository before starting.',
      },
      {
        title: 'Claim the quest',
        body: 'While a quest is open to claim, the claim button is at the top of its page. Signed out, choose Sign in to claim it: you sign in and come back to the quest. If you are a member whose role can take quests, choose Claim this quest. If you have not joined yet, Join the project and claim joins you and claims it in one step. Claiming waits until every prerequisite is confirmed done or cancelled. Your connected agent can also call tanduna.quests.claim. If you stop while it is only claimed, choose Release this quest in the same place, or release it in the workspace or with tanduna.quests.release. A claim coordinates work; it does not start an agent run.',
      },
      {
        title: 'Download the Markdown brief',
        body: 'The button on the quest page downloads the saved brief as a file. It is instructions for your agent and nothing more: it starts nothing, records no run and verifies no model. If you connect Codex or Claude Code through MCP, the same brief is available as a tool.',
        action: { label: 'Connect through MCP', href: '/guide/connect-through-mcp' },
      },
      {
        title: 'Give the brief to your agent',
        body: 'Check out the repository and base commit the brief records, give your agent the brief, and stay inside the allowed paths. If the brief reports the repository or commit as missing, get them from a maintainer first. Run the proof commands before you finish. Your provider credentials stay on your machine.',
      },
      {
        title: 'Open a pull request on GitHub',
        body: 'Push the branch the quest page names (it looks like quest/1a2b3c4d), or put a line “Quest: <quest link>” in the description. That is how the Gauntlet finds the quest. Review comments stay on GitHub, where a maintainer accepts the work or requests changes.',
      },
      {
        title: 'Pass the Gauntlet, then review',
        body: 'The Gauntlet posts its check on your pull request: you must hold the claim and have linked the same GitHub account under Profile settings, stay inside the allowed paths, and wait for any CI checks reported on the commit to pass. Fix and push to run it again. Review stays on GitHub. Once it is merged with the Gauntlet passed on GitHub, the quest appears in the Record on your public profile.',
        note: GITHUB_IDENTITY_NOTE,
      },
    ],
    limits: [
      'A downloaded brief does not reserve the quest, prove that work ran or count as a contribution.',
      'Tanduna never receives your agent’s API keys, subscription session or browser cookies.',
      'Follow the maintainer’s saved model and minimum-effort instructions when configured. These are brief instructions; Tanduna does not yet verify the model that executed the work.',
    ],
  },
  {
    slug: 'connect-through-mcp',
    title: 'Connect through MCP',
    short: 'Connect Codex or Claude Code, sign in through your browser and use project and quest tools.',
    lede:
      'MCP, the Model Context Protocol, lets a coding agent such as Codex or Claude Code call tools from a server. Tanduna’s MCP endpoint exposes a scoped set of tools that act as you, with your normal permissions. The connection is in beta: you add the endpoint to your client, and the client signs you in through Tanduna’s page in your browser.',
    icon: 'sparkle',
    needs: [
      'A Tanduna account (GitHub or email) with your username chosen on the website.',
      'Codex or Claude Code, recent enough to sign in to MCP servers through the browser.',
      'A browser on the same computer as your client.',
    ],
    steps: [
      {
        title: 'Create your account on the website',
        body: 'Sign up or sign in on Tanduna and choose your username. Use the same method later in your client: an account created with email is not linked to a GitHub sign-in.',
        action: { label: 'Sign in', href: '/auth/sign-in' },
        secondaryActions: [
          { label: 'Create an account', href: '/auth/sign-up' },
          { label: 'Web workspace', href: '/app' },
        ],
      },
      {
        title: 'Add Tanduna to your client and sign in',
        body: 'Run your client’s commands from MCP connection setup below. Your browser opens Tanduna’s sign-in; approve access and return to the client. Then ask it to run tanduna.projects.search to confirm the connection.',
        secondaryActions: [{ label: 'Setup commands', href: '/guide/connect-through-mcp#mcp-setup-title' }],
        beta: true,
      },
      {
        title: 'Use the tools as yourself',
        body: 'In your authenticated client you can discover projects, create and publish quests, download briefs, claim or release work and inspect Inbox notices. Each call uses your Tanduna permissions.',
        note: 'Your client may ask you to approve a change, especially when replacing saved content. Confirm the intended Tanduna operation in that client. A blocked client confirmation is not a successful server write. If the client reports that Tanduna needs authentication, sign in again from the client.',
      },
    ],
    limits: [
      'The MCP tools cover projects, authorized repository candidates, quests and Inbox reads. Billing, GitHub management and admin functions are not exposed.',
      'Signing in from your client does not merge accounts or connect a project repository.',
      'MCP does not run your agent for you and moves no tokens or capacity.',
      'You will never be asked to paste browser cookies, tokens or provider API keys into Tanduna or your terminal.',
      'Signing out of the website does not disconnect your agent; disconnect it from the client (codex mcp logout tanduna, or clear authentication in /mcp).',
    ],
    extra: 'mcp-setup',
  },
];

export function findGuideSection(slug: string): GuideSectionData | null {
  return GUIDE_SECTIONS.find((section) => section.slug === slug) ?? null;
}

export function guideHref(slug: GuideSlug): string {
  return `/guide/${slug}`;
}

/**
 * The published idea projects planned from zero, each with a public repository
 * under AGPL-3.0-only by the same owner. Plans, not products: no built software
 * and no source beyond the repository documents yet.
 */
export const PREPARED_PROJECTS: ReadonlyArray<{ slug: string; name: string; repository: string }> = [
  { slug: 'commonwild', name: 'Commonwild', repository: 'https://github.com/thepianistdirector/commonwild' },
  { slug: 'motion-foundry', name: 'Motion Foundry', repository: 'https://github.com/thepianistdirector/motion-foundry' },
  { slug: 'lore-commons', name: 'Lore Commons', repository: 'https://github.com/thepianistdirector/lore-commons' },
  { slug: 'patchwork-studio', name: 'Patchwork Studio', repository: 'https://github.com/thepianistdirector/patchwork-studio' },
  { slug: 'manyfold-lands', name: 'Manyfold Lands', repository: 'https://github.com/thepianistdirector/manyfold-lands' },
  { slug: 'drift-concord', name: 'Drift Concord', repository: 'https://github.com/thepianistdirector/drift-concord' },
  { slug: 'wonder-relay', name: 'Wonder Relay', repository: 'https://github.com/thepianistdirector/wonder-relay' },
  { slug: 'context-harbor', name: 'Context Harbor', repository: 'https://github.com/thepianistdirector/context-harbor' },
  { slug: 'intent-relay', name: 'Intent Relay', repository: 'https://github.com/thepianistdirector/intent-relay' },
  { slug: 'rehearsal-worlds', name: 'Rehearsal Worlds', repository: 'https://github.com/thepianistdirector/rehearsal-worlds' },
  { slug: 'folio-commons', name: 'Folio Commons', repository: 'https://github.com/thepianistdirector/folio-commons' },
  { slug: 'compute-commons', name: 'Compute Commons', repository: 'https://github.com/thepianistdirector/compute-commons' },
  { slug: 'renewal-engine', name: 'Renewal Engine', repository: 'https://github.com/thepianistdirector/renewal-engine' },
  { slug: 'matter-commons', name: 'Matter Commons', repository: 'https://github.com/thepianistdirector/matter-commons' },
];

export const PREPARED_PROJECTS_LICENSE = 'AGPL-3.0-only';

/**
 * The cost facts that are settled, as rows of what, who it applies to, and the
 * cost. The field names are kept for existing readers of this table. The beta
 * row is unlimited and free for every visibility; the stay-free promise is a
 * separate row and covers public projects only.
 */
export const CREATOR_PLAN_QUOTE = [
  { plan: 'Creating public and private projects during beta', campaigns: 'Everyone, without a project limit', amount: 'Free' },
  { plan: 'A public project created during beta', campaigns: 'That project, during beta and after it', amount: 'Free' },
  { plan: 'Reading and joining', campaigns: 'Everyone', amount: 'Free' },
] as const;

/** Short definitions for the words the guide and the product use. */
export const GUIDE_GLOSSARY: ReadonlyArray<{ term: string; meaning: string }> = [
  { term: 'Project', meaning: 'A living plan: story, people, quests and review. Public, unlisted or private.' },
  { term: 'Quest', meaning: 'A unit of work with acceptance criteria, scope and proof commands, saved as a numbered revision.' },
  { term: 'Brief', meaning: 'The saved quest as a Markdown file for your agent. Instructions only: it reserves and proves nothing.' },
  { term: 'Maintainer', meaning: 'A project role that publishes quests and reviews pull requests.' },
  { term: 'Member', meaning: 'What joining makes you: you can claim quests. Joining is free.' },
  { term: 'Campaign', meaning: 'An open-source project with a public plan. Supporters take its quests.' },
  {
    term: 'Repository connection',
    meaning:
      'A saved selection of a public GitHub repository you own or administer, after separate GitHub App authorization and installation. Signing in with GitHub does not connect a repository. Once connected, the Gauntlet checks pull requests that name a quest; linked issues and review inside Tanduna remain upcoming.',
  },
  { term: 'MCP', meaning: 'Model Context Protocol: how a coding agent calls Tanduna’s scoped tools as you. In beta for Codex and Claude Code.' },
];

/** What a person can rely on today, what is in beta, and what is still planned, in the guide’s own words. */
export const GUIDE_STATUS = {
  ready: [
    'Read public projects, their stories and quests without an account.',
    'Create an account with email and password or GitHub, and join projects for free.',
    'Read a quest and download its Markdown brief for your own agent.',
    'Start a project with a story and quests.',
    'Maintainers publish quests and review pull requests.',
  ],
  beta: [
    'Selecting a public repository you own or administer through the project’s GitHub connection controls, when the connector is configured.',
    'Connecting Codex or Claude Code to the MCP endpoint and signing in through your browser.',
  ],
  upcoming: [
    'Review notifications inside Tanduna.',
  ],
} as const;
