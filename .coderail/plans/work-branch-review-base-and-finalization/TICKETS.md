# Work branch review base and finalization tickets

The [idea](IDEA.md) defines the workflow and verification expectations.

| Ticket | Deliverable | Dependencies |
| --- | --- | --- |
| [0065 — Keep work review ranges and pull requests based on main](../../tickets/closed/0065-keep-work-review-ranges-and-pull-requests-based-on-main.md) | Start work from local `main` and keep work status and pull requests based on `main` after publication. | None |
| [0066 — Finalize work branches with a safe fast-forward to main](../../tickets/closed/0066-finalize-work-branches-with-a-safe-fast-forward-to-main.md) | Publish the original commits to `main`, sync the local checkout, and clean up work refs safely. | 0065 |
