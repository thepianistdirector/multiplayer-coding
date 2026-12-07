---
name: tanduna-fable-design
description: Author Tanduna landing pages and product UI with Fable 5.1 Medium in the Ticket & Stamp direction (war on slop, inference-only backing), using current product contracts and rendered evidence.
---

# Tanduna design for Fable 5.1 Medium

Use this skill only for Tanduna's product design work. Every new invocation, including a resumed session, must use Fable 5.1 at Medium. Lucas revised this rule on September 5, 2026, superseding High; already-running invocations keep their existing effort until they finish. Model substitution needs Lucas's decision. The root agent integrates engineering, supplies runtime evidence, and arranges an independent critic. Do not delegate from the design session.

Read `docs/rethink/2026-12-06-tanduna-first-principles.md` (Spanish; the thesis, route and decisions), `docs/rethink/memory.md`, the clickable reference `docs/rethink/prototype/index.html`, and the assigned route with its data contract. The December 2026 rethink supersedes the September crowdfunding direction and the Linear-dark foundation.

Direction, as Lucas approved it on 2026-12-06:
- Positioning: the admission layer for agent-built open source. Tone is war on slop: name the enemy (slop), never a brand or provider. Hero "AI slop is killing open source. We built the bouncer."; brand line "Agents welcome. Slop isn't."
- Route every contribution takes: Roadmap → Quest → Claim → Run → Gauntlet → Review → Record. Mark stations the product does not run yet with "Soon".
- Visual system "Ticket & Stamp": warm paper canvas, white tickets with ink borders and hard offset shadows, cobalt (#2a3cf5) for structure and the primary control, stamp red (#e23a1a, text #c22f12) only for verdicts (bounced, finalist, the Gauntlet), highlighter yellow (#ffe14a) only for Fuel. Archivo (wide, 800) for display, Inter for text, JetBrains Mono for data. Tokens live in `apps/web/app/globals.css`; fonts come from next/font in `apps/web/app/layout.tsx`.
- Cut text: one line per idea, short labels, no paragraphs where a ticket, stamp or number can say it.

## Product distinctions the interface must preserve

- The living project is central. Show people, initiatives, conversations, decisions, capacity, work, and review in a coherent project context.
- Open source is always free. Pro and Talent follow about a week after the OSS launch, Teams/enterprise in 3–4 weeks; the subscription payment provider and Pro price are Lucas's pending decisions, so label paid plans as upcoming. Participation is not a seat fee. Public visibility does not imply an open-source license.
- Backers contribute inference only, never money: their own agent on their machine with their own login, a capped key used only for quests a maintainer accepted, or labeled partner credits. Show Fuel in tokens or agent-hours, never USD. Never use copy like "donate, share or pool your subscription" or "earn from your plan"; Tanduna never touches AI credentials. Do not depict provider-credit transfer, cryptocurrency, or a token market.
- Project steering combines options, discussion, voting and capacity allocation. A poll must explain eligibility and vote weight; show proposed rules as provisional until approved. Distinguish a recommendation, vote result, funding allocation, task authorization, execution, and human acceptance.
- AI recommendations need a stated basis, assumptions, risks, estimate ranges and uncertainty. Never render hand-written example analysis as an actual AI run or an estimate as measured consumption.
- Public views make campaigns, waves, tasks and contribution choices understandable. Distinguish lending inference from choosing a quest and downloading an agent work brief. A brief does not reserve work or prove execution; an observed CLI run and human acceptance are separate evidence.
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
