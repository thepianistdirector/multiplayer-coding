/** The maintainer's switch for pull requests that name no quest. */
export function QuestRuleSetting({
  projectSlug,
  requireQuest,
  action,
}: {
  projectSlug: string;
  requireQuest: boolean;
  action: (form: FormData) => Promise<void>;
}) {
  return (
    <section className="td-group" aria-labelledby="quest-rule-title">
      <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] p-4">
        <h2 id="quest-rule-title" className="text-sm font-semibold">
          Pull requests without a quest
        </h2>
        <p className="text-sm">
          {requireQuest
            ? 'An outside pull request that names no quest fails the Gauntlet, with a link to your open quests. Members of the repository, your maintainers and dependency bots are exempt.'
            : 'The Gauntlet ignores pull requests that name no quest.'}
        </p>
        <form action={action}>
          <input type="hidden" name="slug" value={projectSlug} />
          <input type="hidden" name="require" value={String(!requireQuest)} />
          <button type="submit" className="td-btn td-btn-sm">
            {requireQuest ? 'Stop requiring a quest' : 'Require a quest'}
          </button>
        </form>
        {requireQuest ? <p className="text-sm td-muted">Checks already posted stay as they are if you stop.</p> : null}
      </div>
    </section>
  );
}
