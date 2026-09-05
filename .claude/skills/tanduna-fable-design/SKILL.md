---
name: tanduna-fable-design
description: Author Tanduna landing pages and product UI with Fable 5.1 Medium, using the project's brand, current product contracts, and rendered evidence.
---

# Tanduna design for Fable 5.1 Medium

Use this skill only for Tanduna's product design work. Every new invocation, including a resumed session, must use Fable 5.1 at Medium. Lucas revised this rule on September 5, 2026, superseding High; already-running invocations keep their existing effort until they finish. Model substitution needs Lucas's decision. The root agent integrates engineering, supplies runtime evidence, and arranges an independent critic. Do not delegate from the design session.

Read `docs/product/2026-09-05-public-crowdfunding-direction.md`, the assigned route and its data contract, and `.codex/workflow/tanduna-visual-reset/DESIGN-REFERENCE-PACK.md`. The current direction is public crowdfunding; private-project work is paused. Lucas selected Linear for the visual foundation and a crowdfunding approach for project discovery. Preserve the accepted current foundation and working interactions while revising content and flows for that direction. Historical MULTIPLAYER package identifiers are implementation details; the public brand is Tanduna, with the tagline “Give your ideas a team.”

## Product distinctions the interface must preserve

- The living project is central. Show people, initiatives, conversations, decisions, capacity, work, and review in a coherent project context.
- Public creators have one active published campaign free; $25/month includes three, then $10/month per additional active campaign. Archiving frees a slot. Label the plan as upcoming until the catalog, publication accounting and checkout are implemented. Participation is not a seat fee. Remove private-project marketing and do not carry over private fees or hosting offers. Public visibility does not imply an open-source license.
- Contributed capacity is authorization for work in an approved execution environment. Do not depict provider-credit transfer, cryptocurrency, or a token market.
- Project steering combines options, discussion, voting and capacity allocation. A poll must explain eligibility and vote weight; show proposed rules as provisional until approved. Distinguish a recommendation, vote result, funding allocation, task authorization, execution, and human acceptance.
- AI recommendations need a stated basis, assumptions, risks, estimate ranges and uncertainty. Never render hand-written example analysis as an actual AI run or an estimate as measured consumption.
- Public views make campaigns, waves, tasks and contribution choices understandable. Distinguish pledging an API-equivalent capacity allowance from choosing a task and downloading an agent work brief. A brief does not reserve work or prove execution; an observed CLI run and human acceptance are separate evidence.
- Project collaboration, governance and work management are web-based. A small installable personal-computer connector may expose pairing, runner status and pause/stop controls; do not turn it into a full desktop product or expand hosted credential access.

## Design method

Make one coherent visual direction and apply it to connected flows. Prefer a compact rationale and inspectable screens over long design essays. Rebuild the visual system from the selected reference rather than recoloring the rejected UI. Match composition, alignment, typography hierarchy, spacing, density, navigation and interaction patterns very closely. Keep deviations limited and explicit: Tanduna's identity, truthful product content, and the controls its actual workflows require. Keep shared typography, spacing, controls, status language and focus treatment consistent across landing and product.

Choose inspectable comparable products for the problem at hand. Explain the relevant comparison briefly: for example GitHub for source/review familiarity, Linear for concise work navigation, and Open Collective for contribution transparency. These are design references, not instructions to add vendors, copy their branding, or infer their features without inspection.

Use clear hierarchy, useful density, readable type, strong contrast and deliberate empty space. Avoid generic gradient heroes, decorative dashboard cards, fake social proof and unsupported metrics. Product language should help a person decide or act; keep internal protocol and provider mechanics out of ordinary flows unless they affect that decision.

Implement ordinary loading, empty, validation-error and recovery states within the assigned product scope. Never announce success before the authoritative response. Preserve useful input after failure, prevent duplicate submissions, and show the next action. Lucas has explicitly excluded all cyber/security work; do not investigate, implement or test those surfaces. Existing deferred notes remain in `docs/security-future-work.md`.

## Evidence and ownership

Write only assigned paths. Do not install dependencies, change security headers or authorization, modify credentials, deploy, publish, commit, push, create pull requests, or invoke external services. Use existing components and platform primitives. Keep secrets and private unrelated source out of design artifacts.

For each stable candidate, report changed paths, working data/actions, missing backend contracts, and the precise desktop/mobile and keyboard states the root should inspect. Root verification must include rendered primary flows, small screens, keyboard focus, accessible names and status announcements, contrast, overflow, console/network errors, and recovery. A source edit, mockup, or screenshot alone is not an integrated feature.

Return critic findings to the same UI owner. Fix the largest material gap, then freeze the revised candidate for another inspection. Preserve supported dissent and do not reduce an acceptance condition to obtain approval.
