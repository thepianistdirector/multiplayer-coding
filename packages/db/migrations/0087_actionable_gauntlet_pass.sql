-- A Gauntlet pass is offered for review only while it can be trusted (TL-A01): judged on the current
-- head, answering the latest request, and with its check run confirmed by GitHub.

-- Readers apply that rule themselves (REVIEWABLE_HEAD in packages/server/src/pg/pull-activity.ts), so
-- they may compare the two request counters and the commit the check run was written on, a commit of the
-- pull request they can already read (row security is unchanged). The run's id on GitHub, the lease, the
-- re-run state, error text, connection and author ids stay server-side.
GRANT SELECT (request_seq, evaluated_seq, check_run_sha) ON public.gauntlet_pulls TO app_user;

-- "Ready for review" waits for the same conditions as the queue: until now it was sent when the verdict
-- was stored, before GitHub had accepted the check run, and stayed true-looking if GitHub refused it.
-- The notice id still names the head, so the later update that makes a pass reviewable tells each
-- maintainer once. A row whose confirmed run is on another commit (saved before the Gauntlet republished
-- on reopening) announces nothing until a run is written on its head. A bounce is told as before: the
-- quest page shows it whatever GitHub answered.
DROP TRIGGER gauntlet_pulls_notify ON public.gauntlet_pulls;
CREATE TRIGGER gauntlet_pulls_notify
AFTER INSERT OR UPDATE ON public.gauntlet_pulls
FOR EACH ROW
WHEN (NEW.pull_state = 'open' AND NOT NEW.draft AND NEW.evaluated_sha = NEW.head_sha
      AND (NEW.status = 'BOUNCED'
           OR (NEW.status = 'PASSED' AND NEW.task_id IS NOT NULL
               AND NEW.evaluated_seq >= NEW.request_seq AND NEW.publish_state = 'PUBLISHED'
               AND NEW.check_run_sha = NEW.head_sha)))
EXECUTE FUNCTION public.notify_gauntlet_verdict();
