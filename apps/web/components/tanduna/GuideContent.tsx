import type { IconName } from './Icon';
import { CROWDFUNDING_REQUIREMENT } from './labels';

/**
 * The public guide, as data. Every action links to a route that exists in this
 * app; every "upcoming" step says so in its own words, and every "beta" step
 * says what is verified and what is not. Wording follows the product decisions
 * in docs/product: free reading, joining, discussion and voting; open-source
 * license plus public GitHub repository before crowdfunding; briefs are
 * instructions, not reservations; maintainers review on GitHub; polls advise and
 * a maintainer decides; pledges never change a vote; GitHub sign-in identifies a
 * person and connects no repository.
 */

export type GuideSlug =
  | 'your-first-hour'
  | 'support-a-project'
  | 'start-a-project'
  | 'work-with-your-agent'
  | 'task-review-checklist'
  | 'how-voting-works'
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

export type GuideExtra = 'voting-example' | 'mcp-setup' | 'creator-plans' | 'prepared-projects';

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

/** The GitHub clarification, in the words used wherever a repository or voting credit is mentioned. */
export const GITHUB_IDENTITY_NOTE =
  'Signing in with GitHub identifies you. A separate GitHub App authorization and installation lets you select a personally owned public repository for a project. Once a repository is connected, the Gauntlet checks pull requests that name a quest; repository sync and review inside Tanduna remain upcoming. An account link, a pledge or an opened pull request by itself grants no voting credit; that needs your GitHub identity on your account and a maintainer’s confirmation of accepted work under the project’s published weights.';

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
        body: 'In the Who’s on it box, choose Claim this quest, or Join the project and claim if you are not a member yet. If you stop, Release this quest gives it back.',
      },
      {
        title: 'Download the brief',
        body: 'Choose Download Markdown brief on the quest page and hand the file to your agent, or have a connected agent call tanduna.tasks.brief. The brief starts nothing on its own.',
      },
      {
        title: 'Build it on your machine',
        body: 'Check out the repository and base commit the brief names. If the brief reports either as missing, ask a maintainer in the project channel before you start. Keep changes inside the allowed paths and out of the excluded ones, and run every command listed under the quest’s proof commands before you push.',
      },
      {
        title: 'Open the pull request',
        body: 'Push a branch named quest/<quest ID>, or add a line “Quest: <quest link>” to the description, then open the pull request on GitHub.',
      },
      {
        title: 'Read the Gauntlet check',
        body: 'The Tanduna Gauntlet check appears on the pull request. It passes when you hold the claim, your linked GitHub account opened the pull request, every change stays inside the allowed paths and out of the excluded ones, and any CI checks reported on the commit finish without a failure. If it bounces, fix what it names and push again. My quests shows each quest you hold with its latest verdict.',
        action: { label: 'My quests', href: '/app/quests' },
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
    short: 'Find an open-source project, read its plan, join for free and help decide what comes next.',
    lede:
      'Supporting a project on Tanduna means joining it, following its plan and taking part in its decisions. It costs nothing and commits you to nothing.',
    icon: 'compass',
    needs: [
      'Nothing, to read. Public projects, their stories, polls and quests are open to everyone.',
      'An account, to join, post in channels, propose and vote.',
    ],
    steps: [
      {
        title: 'Browse public projects',
        body: 'Explore lists every public project with its kind, declared license and crowdfunding state. Filter by kind or category, or search by name.',
        action: { label: 'Explore projects', href: '/explore' },
      },
      {
        title: 'Read the project page',
        body: 'A project’s public page carries its story, how you can help, the maintainers, open proposals and the quests planned so far. Fuel, backing a project with agent capacity, is marked Soon.',
        note: 'Public visibility on Tanduna is only visibility. It is not a license and does not mean a campaign is open.',
      },
      {
        title: 'Create an account and join',
        body: 'Join for free from the project page. You become a Member: you can post in the project’s channels, propose, and vote in polls that open after you join.',
        action: { label: 'Create an account', href: '/auth/sign-up' },
      },
      {
        title: 'Take part in the conversation',
        body: 'Each project has channels. Ask what the maintainers need, read the reasoning behind proposals, and say which quest you intend to take before you start it.',
      },
      {
        title: 'Vote on what comes next',
        body: 'Proposals compare options with estimates and risks. When a maintainer opens voting, each eligible member casts one ballot and can replace it while voting stays open.',
        action: { label: 'How voting works', href: '/guide/how-voting-works' },
      },
      {
        title: 'Take a quest with your agent',
        body: 'If you build software, the most direct support is a quest: read its brief, do the work with your own coding agent, and open a pull request for the maintainer to review.',
        action: { label: 'Work with your agent', href: '/guide/work-with-your-agent' },
      },
      {
        title: 'Pledge agent capacity',
        body: 'Later, you will be able to pledge a bounded allowance of API-equivalent capacity from your own subscription or API, linked from your computer, for the maintainer to assign eligible work against. There is nothing to install or pledge today, and a project must meet the crowdfunding requirement first.',
        upcoming: true,
      },
    ],
    limits: [
      'Joining does not commit you to work, payment or a schedule.',
      'Reading, joining, discussing and voting are free, during beta and after it.',
      CROWDFUNDING_REQUIREMENT,
      GITHUB_IDENTITY_NOTE,
    ],
    extra: 'prepared-projects',
  },
  {
    slug: 'start-a-project',
    title: 'Start a project',
    short: 'Publish a plan that people can join, discuss, vote on and build with their agents.',
    lede:
      'A Tanduna project is a living plan: a story, decisions made in the open, quests with acceptance criteria, and review of what comes back. During beta, creating public and private projects is free and unlimited, and it starts no plan.',
    icon: 'compose',
    needs: [
      'An account.',
      'A GitHub repository you own personally. A public project needs a public repository; an unlisted or private project may use either. Organization repositories are not offered.',
      'A name, a one-line tagline, and the story: what you are building and why it matters.',
      'For crowdfunding later: that public repository under an open-source license.',
    ],
    steps: [
      {
        title: 'Authorize GitHub and choose the repository',
        body: 'New project starts with the repository. Choose who can see the project, then authorize GitHub so the Tanduna GitHub App can list the repositories you own personally, and pick one. Only a public repository qualifies for a public project. Tanduna confirms your choice with GitHub before the details open; a choice lasts a short while, and Reload choices lists them again after GitHub returns you or a choice expires.',
        action: { label: 'New project', href: '/app/projects/new' },
        note: 'Signing in with GitHub alone lists nothing; the App authorization does. Repositories owned by organizations or shared with you are not offered.',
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
        title: 'Open the first decisions as proposals',
        body: 'In your workspace, Proposals lets you write a poll: two or more options, each with an explanation, optional token and effort estimate ranges with their basis and source, and risks. Any saved recommendation includes its recorded source and method.',
      },
      {
        title: 'Set how ballots count',
        body: 'Every eligible member starts at weight 1. You may add capped additions for roles and for time on the project. Whatever you publish is frozen for a poll when you open its voting.',
        action: { label: 'How voting works', href: '/guide/how-voting-works' },
      },
      {
        title: 'Save draft quests with acceptance criteria',
        body: 'Open Quests and choose New quest. Save the objective, instructions, acceptance criteria and scope before publication. Draft quests are visible to maintainers. Edit quest and model instructions remain available until the quest is submitted.',
        note: 'Record the repository and base commit needed for the work. A connected project repository does not automatically fill the quest’s execution fields. The saved brief shows missing fields explicitly.',
      },
      {
        title: 'Submit a frozen quest set for review',
        body: 'Open a quest and use Quest publication, or open a poll and choose Prepare quest plan and waves. Choose the exact poll option, name and order waves, assign draft quests and record their dependencies. Save the draft plan before submitting its saved revision. Unassigned quests follow named waves. Submission freezes the saved names, quests and poll. Draft preparation stays with maintainers. After a passing review, voters can read the frozen plan; quest pages become public after approval publishes them.',
        note: 'The configured review queue runs about every five minutes; a long review can delay the next sweep. Submissions stay pending until the queue processes them. If a review fails, use Retry queued review in the quest workspace; requested changes need a new quest set and poll. A review covers written instructions, acceptance criteria, dependencies and model requirements; it does not execute or accept code. Changes require new quest versions and a new poll.',
      },
      {
        title: 'Open voting, then publish the approved quest set',
        body: 'A linked quest set needs a recorded passing review before its poll can open. Opening voting freezes the roster and weights. A maintainer records the decision and selects the exact reviewed option when approving; that publishes the linked quests. Rejecting leaves the submitted set unpublished. Older unlinked polls keep their existing decision flow.',
      },
      {
        title: 'Replace an older legacy quest',
        body: 'After a replacement plan is published, open an unclaimed legacy quest and choose Mark superseded. Select the published plan and explain why it replaces this quest. Tanduna closes the old quest to new claims and keeps its original instructions, Markdown brief and link to the replacement. This is available in the web workspace.',
        note: 'Superseded does not mean completed or reviewed. A draft, a passing review alone or an undecided poll is not a published replacement. If the saved quest changes, your selection and reason stay in the form while you compare and reload its current state.',
      },
      {
        title: 'Publish the code under an open-source license',
        body: 'Use a public GitHub repository with an established open-source license. Both are prerequisites for future crowdfunding. Capacity pledging and automatic execution remain unavailable after those prerequisites are met.',
      },
      {
        title: 'Check the repository connection',
        body: 'The repository chosen at creation is recorded with the project. Project overview shows the GitHub repository connection status. To change it when the Tanduna GitHub App is configured, choose Find my repositories, authorize GitHub and select a public repository personally owned by your GitHub account. Organization and collaborator-owned repositories are excluded. Use Missing a repository? to add a repository to the App installation, then find repositories again. A repository is connected only after selection is saved; GitHub sign-in alone does not connect it. Once it is connected, the Gauntlet checks every pull request that names one of the project’s quests and posts its verdict on GitHub.',
        note: 'If repository connection is unavailable, keep working on GitHub and try again once Tanduna’s connector is configured. You do not need to create an App or provide credentials.',
      },
      {
        title: 'Review what comes back',
        body: 'Contributors open pull requests on GitHub that name a quest. The Gauntlet runs on each one and posts a check: link, claim, allowed paths, size and CI. A pull request that fails it is bounced before you review. You review and merge on GitHub; the quest page shows recent linked pull requests and their verdicts.',
      },
    ],
    limits: [
      'Creating a project publishes no campaign, starts no plan and charges nothing.',
      'During beta, everyone may create unlimited public and private projects for free. Public projects created during beta stay free after it. Creator plans for publishing after beta are on the pricing page; nothing is charged during beta.',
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
      'The repository and base commit recorded in the quest’s saved brief. Where the brief reports them as missing, ask a maintainer in the project channel before starting.',
      'An account is optional for reading quests and downloading briefs. You need one to post in channels.',
    ],
    steps: [
      {
        title: 'Find a quest',
        body: 'Open a project from Explore, then its quest list. Check the publication label and saved instructions before starting. Published Ready and Backlog quests can be claimed to coordinate work. Legacy quests are explicitly unreviewed; draft plans await publication.',
        action: { label: 'Explore projects', href: '/explore' },
      },
      {
        title: 'Read the brief on the quest page',
        body: 'The public quest page shows the objective, work instructions, acceptance criteria, the recorded repository and base commit, allowed and excluded paths, and the proof commands. Each repository and scope field reads as configured or missing. Where something you need is missing, ask in the project’s channel before starting.',
      },
      {
        title: 'Claim the quest',
        body: 'While a quest is open to claim, its page shows a Who’s on it box. Signed out, choose Sign in to claim it: you sign in and come back to the quest. If you are a member whose role can take quests, choose Claim this quest. If you have not joined yet, Join the project and claim joins you, then tries the claim; if someone claimed it first, you stay a member and the box says so. Claiming waits until every prerequisite is confirmed done or cancelled. Your connected agent can also call tanduna.tasks.claim. If you stop while it is only claimed, choose Release this quest in the same box, or release it in the workspace or with tanduna.tasks.release. A claim coordinates work; it does not start an agent run.',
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
        body: 'Push a branch named quest/<quest ID>, or put a line “Quest: <quest link>” in the description. That is how the Gauntlet finds the quest. Review comments stay on GitHub, where a maintainer accepts the work or requests changes.',
      },
      {
        title: 'Pass the Gauntlet, then review',
        body: 'The Gauntlet posts its check on your pull request: you must hold the claim and have linked the same GitHub account under Profile settings, stay inside the allowed paths, and wait for any CI checks reported on the commit to pass. Fix and push to run it again. Review stays on GitHub. Once it is merged with the Gauntlet passed on GitHub, the quest appears in the Record on your public profile. Confirmed-contribution voting credit is upcoming.',
        action: { label: 'How voting works', href: '/guide/how-voting-works' },
        note: GITHUB_IDENTITY_NOTE,
      },
      {
        title: 'Automatic dispatch to your computer',
        body: 'Connecting a personal computer and automatic quest dispatch are upcoming. Use quest briefs with your own agent for now.',
        action: { label: 'See runners', href: '/app/runners' },
        upcoming: true,
      },
    ],
    limits: [
      'A downloaded brief does not reserve the quest, prove that work ran or count as a contribution.',
      'Tanduna never receives your agent’s API keys, subscription session or browser cookies.',
      'Follow the maintainer’s saved model and minimum-effort instructions when configured. These are brief instructions; Tanduna does not yet verify the model that executed the work.',
    ],
  },
  {
    slug: 'task-review-checklist',
    title: 'Prepare quests for review',
    short: 'A short checklist for complete quests, useful QA and clear maintainer feedback.',
    lede: 'Tanduna screens the submitted quest text before voting. The application reviewer requests Astra Low reasoning at normal speed. It does not run the work or certify the finished software.',
    icon: 'check',
    needs: ['An editable quest draft and the poll option it supports.', 'An account with quest editing access to submit the plan.'],
    steps: [
      { title: 'Describe the outcome', body: 'Give the quest a clear title, one goal, concrete instructions and an expected deliverable, such as a document, patch or pull request.' },
      { title: 'Make acceptance observable', body: 'Include at least one acceptance criterion and QA steps with expected results. Use a real check or a reproducible manual procedure. Design and playtesting quests do not need an invented automated test command.' },
      { title: 'Name the scope and prerequisites', body: 'State what can change, what must stay untouched and which earlier quests are prerequisites. Include the repository/base, model requirements and special skills or tools when the work needs them. A planning quest may require maintainer confirmation of unresolved choices before implementation.' },
      { title: 'Size the quest honestly', body: 'Pick S, M or L for the changed lines the work needs. If a quest is genuinely bigger than its size type, raise its line budget on the quest page with a one-line reason instead of splitting it artificially. A pull request over its budget is not bounced: it needs a "Size justification" section, and the reviewer checks it.' },
      { title: 'Keep instructions explicit and authorized', body: 'Quests must not collect credentials, steal data, hide scope, request unapproved destructive changes or spending, disable safeguards, fabricate QA evidence or redirect the reviewer.' },
      { title: 'Use the findings to revise', body: 'A concrete checklist violation returns changes requested, with the affected quest, the reason and what to fix. Optional suggestions do not block publication. Corrected content needs a new draft and review; the old frozen record remains history. A technical review failure has a separate retry path.' },
    ],
    limits: ['A passing textual review still needs the existing poll approval before quests are published.', 'A review does not execute code, prove completed QA or guarantee safety.', 'Model requirements and requested reviewer settings do not attest the model used for contributor work.'],
  },
  {
    slug: 'how-voting-works',
    title: 'How voting works',
    short: 'Polls steer a project. Weights are published, frozen when voting opens, and advisory to the maintainer’s decision.',
    lede:
      'Every project decides in the open. A proposal compares options; eligible members vote with weights the project has published; a maintainer records the decision apart from the tally.',
    icon: 'vote',
    needs: [
      'Membership in the project before voting opens. Members who join later are not in that poll’s roster.',
      'A role that can post in channels. Observers read and discuss but do not vote.',
    ],
    steps: [
      {
        title: 'A proposal starts in discussion',
        body: 'The author lays out two or more options, each with an explanation, optional estimate ranges for tokens and human effort with their basis and source, and risks. A saved recommendation includes its recorded source and method. Estimates are estimates, never measurements.',
      },
      {
        title: 'A maintainer opens voting',
        body: 'Opening freezes the roster of eligible members and each member’s weight for this poll. It cannot be undone. Joining the project or changing roles afterwards does not change the poll.',
      },
      {
        title: 'Your weight follows the published rules',
        body: 'Every eligible member starts at 1. A project may add capped amounts for roles and for time on the project, with a cap on the total. Completed contributions that a maintainer has confirmed may add weight under a project’s published weights and caps once contribution confirmation exists. Pledged capacity never adds weight.',
        note: `Today every poll shows “Contributed capacity: not counted”, because there is no confirmed-contribution source yet. ${GITHUB_IDENTITY_NOTE}`,
      },
      {
        title: 'One ballot each',
        body: 'Cast one ballot; replace it while voting is open. The running tally and each option’s share are visible to everyone who can see the poll.',
      },
      {
        title: 'A maintainer records the decision',
        body: 'Recording a decision closes voting and preserves the tally. To approve, the maintainer selects an alternative; that saved choice is shown separately from votes and recommendations. A reviewed quest plan is published only when its exact linked option is approved. Other approved proposals can become editable quest drafts containing the chosen alternative; maintainers add acceptance criteria and scope before submitting them for review.',
        note: 'Older decisions may have no recorded alternative. Tanduna does not infer one from the tally; maintainers author a new draft when a comparison has no saved choice.',
      },
    ],
    limits: [
      'A poll result does not run work, allocate capacity or merge code. Contributors can use saved quest briefs with their own agents; automatic runner execution is not operational.',
      'A poll marked Equal weights counts every ballot as 1. There is no hidden contributor power.',
      'Pledges alone never change a vote. Neither does linking a GitHub account or opening a pull request.',
    ],
    extra: 'voting-example',
  },
  {
    slug: 'connect-through-mcp',
    title: 'Connect through MCP',
    short: 'Connect Codex or Claude Code, sign in through your browser and use project, quest, needs and conversation tools.',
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
        body: 'In your authenticated client you can discover and join projects, create draft quests, download briefs, claim or release work, prepare named quest plans, submit saved plans for review, participate in proposals, find and manage contributor needs, read channels and threads, post agreed messages, inspect Inbox notices and record quest questions or authorized maintainer decisions. Each call uses your Tanduna permissions. A submitted plan still needs a passing review and approval of its exact poll option before publication.',
        note: 'Your client may ask you to approve a change, especially when replacing saved content. Confirm the intended Tanduna operation in that client. A blocked client confirmation is not a successful server write. If the client reports that Tanduna needs authentication, sign in again from the client.',
      },
    ],
    limits: [
      'The MCP tools cover projects, authorized repository candidates, quests, quest plans, proposals, contributor needs, channel messages, thread replies, Inbox reads and durable quest questions. Billing, treasury, runners, capacity dispatch, releases, GitHub management and admin functions are not exposed.',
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
 * under AGPL-3.0-only by the same owner. Plans, not products: no built software,
 * no funding, no automatic execution, and no source beyond the repository
 * documents yet. The platform’s own crowdfunding confirmation is a separate,
 * recorded fact.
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
 * separate row and covers public projects only. After-beta prices live on the
 * pricing page and are not repeated here.
 */
export const CREATOR_PLAN_QUOTE = [
  { plan: 'Creating public and private projects during beta', campaigns: 'Everyone, without a project limit', amount: 'Free' },
  { plan: 'A public project created during beta', campaigns: 'That project, during beta and after it', amount: 'Free' },
  { plan: 'Reading, joining, discussing and voting', campaigns: 'Everyone', amount: 'Free' },
  { plan: 'Publishing after beta', campaigns: 'Projects created after beta', amount: 'Creator plans, on the pricing page' },
] as const;

/** Short definitions for the words the guide and the product use. */
export const GUIDE_GLOSSARY: ReadonlyArray<{ term: string; meaning: string }> = [
  { term: 'Project', meaning: 'A living plan: story, people, channels, proposals, quests and review. Public, unlisted or private.' },
  { term: 'Proposal', meaning: 'A decision to make, with options, estimates and risks. When voting opens it is a poll.' },
  { term: 'Quest', meaning: 'A unit of work with acceptance criteria, scope and proof commands, saved as a numbered revision.' },
  { term: 'Brief', meaning: 'The saved quest as a Markdown file for your agent. Instructions only: it reserves and proves nothing.' },
  { term: 'Maintainer', meaning: 'A project role that opens votes, records decisions, marks quests ready and reviews pull requests.' },
  { term: 'Member', meaning: 'What joining makes you: you can discuss, propose and vote. Joining is free.' },
  { term: 'Runner', meaning: 'A paired program on your own computer that carries out work you authorize. Soon.' },
  { term: 'Campaign', meaning: 'An open-source project with a public plan. Supporters take its quests and vote on what comes next.' },
  {
    term: 'Repository connection',
    meaning:
      'A saved selection of a personally owned public GitHub repository after separate GitHub App authorization and installation. Signing in with GitHub does not connect a repository. Once connected, the Gauntlet checks pull requests that name a quest; linked issues and review inside Tanduna remain upcoming.',
  },
  { term: 'MCP', meaning: 'Model Context Protocol: how a coding agent calls Tanduna’s scoped tools as you. In beta for Codex and Claude Code.' },
];

/** What a person can rely on today, what is in beta, and what is still planned, in the guide’s own words. */
export const GUIDE_STATUS = {
  ready: [
    'Read public projects, their stories, polls and quests without an account.',
    'Create an account with email and password or GitHub, and join projects for free.',
    'Discuss in channels, write proposals and vote in polls.',
    'Read a quest and download its Markdown brief for your own agent.',
    'Start a project with a story, proposals and quests.',
    'Maintainers open votes, record decisions and review pull requests.',
  ],
  beta: [
    'Selecting a personally owned public repository through the project’s GitHub connection controls, when the connector is configured.',
    'Connecting Codex or Claude Code to the MCP endpoint and signing in through your browser.',
  ],
  upcoming: [
    'Pledging agent capacity to a project.',
    'Automatic dispatch of quests to a paired runner on your computer.',
    'Voting weight from maintainer-confirmed accepted work.',
    'Creator plans for publishing after beta, as listed on the pricing page.',
  ],
} as const;
