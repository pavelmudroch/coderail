import { Cli } from '@cli';
import type { Command, ParsedArguments, RunContext } from '@commands';
import { Log } from '@log';
import { isAbsolute, relative, SEPARATOR } from '@std/path';
import {
    checkoutRoot,
    getManagedProjectWorktree,
    getWorkMergeContext,
    gitCheckoutEnvironment,
    mergeWork,
    type WorkMergeSelection,
    type WorkRebasePlan,
    workMergeSlugArgument,
} from '@work';

type MergeArguments = { help: boolean; slug?: string; expectedTip?: string; approve?: boolean };

export class Merge implements Command<MergeArguments> {
    readonly requiresInit = false;

    parseArguments(originalArgs: readonly string[]): ParsedArguments<MergeArguments> {
        const positional: string[] = [];
        let expectedTip: string | undefined;
        let approve: boolean | undefined;
        for (const [index, argument] of originalArgs.entries()) {
            if (argument === '-h' || argument === '--help') {
                return { args: { help: true }, rest: [] };
            }
            if (argument === '--') {
                positional.push(...originalArgs.slice(index + 1));
                break;
            }
            if (argument.startsWith('--cleanup=')) {
                expectedTip = argument.slice('--cleanup='.length);
                continue;
            }
            if (argument === '--yes' || argument === '--no') {
                const approval = argument === '--yes';
                if (approve !== undefined && approve !== approval) {
                    Cli.raiseUsageError('Options "--yes" and "--no" are mutually exclusive.', this);
                }
                approve = approval;
                continue;
            }
            const option = /^(--help|--yes|--no)=/.exec(argument)?.[1];
            if (option !== undefined) {
                Cli.raiseUsageError(`Option "${option}" does not take a value.`, this);
            }
            if (argument.startsWith('-')) {
                Cli.raiseUsageError(`Unknown option "${argument}".`, this);
            }
            positional.push(argument);
        }
        const [slug, ...extra] = positional;
        if (extra.length > 0) {
            Cli.raiseUsageError(`Unexpected arguments: ${extra.join(' ')}`, this);
        }
        if (
            expectedTip !== undefined &&
            (slug === undefined || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(expectedTip))
        ) {
            Cli.raiseUsageError(
                'Use --cleanup=<expected-work-tip> with a worktree slug and a full commit ID.',
                this,
            );
        }
        return {
            args: {
                help: false,
                ...(slug === undefined ? {} : { slug }),
                ...(expectedTip === undefined ? {} : { expectedTip }),
                ...(approve === undefined ? {} : { approve }),
            },
            rest: [],
        };
    }

    shouldHandleHelp({ args }: ParsedArguments<MergeArguments>): boolean {
        return args.help;
    }

    getUsage(): string {
        return [
            'Usage:',
            '  cr work merge [--help] [--yes | --no] [<slug>]',
            '  cr work merge --cleanup=<expected-work-tip> <slug>',
            '',
            '  From local main, merge a managed worktree and clean it up.',
            '  A project-local worktree can merge through its project checkout on local main.',
            '  For in-place work, run without a slug on the clean work branch.',
            '  If the work branch needs changes from main, approve a rebase to continue.',
            '',
            'Options:',
            '  -h, --help           Show this help message and exit.',
            '      --yes            Approve the rebase if one is needed.',
            '      --no             Show the rebase plan and stop if a rebase is needed.',
            '      --cleanup        Retry linked cleanup using the original work commit ID.',
        ].join('\n');
    }

    getSubcommand(): undefined {
        return undefined;
    }

    async run({
        context,
        signal,
        configuration,
        parsedArguments,
    }: RunContext<MergeArguments>): Promise<void> {
        let cwd = context.currentWorkingDirectory;
        let environment: Record<string, string> | undefined;
        let projectTarget: string | undefined;
        if (context.repositoryRoot !== undefined) {
            const project = await Deno.realPath(context.repositoryRoot);
            const caller = await Deno.realPath(cwd);
            if (caller !== project) {
                const physicalEnvironment = await gitCheckoutEnvironment(caller, signal);
                const callerCheckout = await checkoutRoot(caller, signal, physicalEnvironment);
                const projectFromCheckout = relative(callerCheckout, project);
                if (
                    isAbsolute(projectFromCheckout) ||
                    projectFromCheckout.split(SEPARATOR)[0] === '..'
                ) {
                    // Across a checkout boundary, Git overrides must not change the target.
                    environment = physicalEnvironment;
                    if ((await getManagedProjectWorktree(project, caller, signal)) !== undefined) {
                        cwd = project;
                        projectTarget = project;
                    }
                }
            }
        }
        const { slug, expectedTip, approve } = parsedArguments.args;
        const interactive = () =>
            !configuration.nonInteractive && !Log.nonInteractive && Deno.stdin.isTerminal();
        const { onMain, candidates, current } = await getWorkMergeContext(cwd, signal, environment);
        if (projectTarget !== undefined && !onMain) {
            throw new Error(
                `Project checkout "${projectTarget}" must hold local main to merge linked work.`,
            );
        }
        let selection: WorkMergeSelection | undefined;
        if (onMain) {
            if (slug !== undefined) {
                selection =
                    expectedTip === undefined
                        ? candidates.find((candidate) => candidate.slug === slug)
                        : { slug, expectedTip };
                if (selection === undefined) {
                    throw new Error(`No managed worktree named "${slug}" was found.`);
                }
            } else if (candidates.length === 0) {
                throw new Error('No managed linked worktrees are available to merge.');
            } else if (candidates.length === 1) {
                [selection] = candidates;
            } else {
                const choices = candidates.map(({ slug, path }) => `  ${slug}  ${path}`).join('\n');
                if (!interactive()) {
                    throw new Error(`Select a worktree with "cr work merge <slug>":\n${choices}`);
                }
                const name = prompt(
                    `Choose a worktree by slug:\n${choices}\nWorktree slug:`,
                )?.trim();
                selection = candidates.find((candidate) => candidate.slug === name);
                if (selection === undefined) {
                    throw new Error('No managed worktree was selected.');
                }
            }
        } else if (slug !== undefined && current === undefined) {
            throw new Error('Run "cr work merge <slug>" from the checkout on local main.');
        }
        const result = await mergeWork(cwd, signal, selection, environment, (plan) => {
            Log.output(
                `Rebase ${plan.branch} onto ${plan.targetName} at ${plan.target} in "${plan.checkout}".`,
            );
            if (plan.publishedTip === undefined) {
                Log.output('After rebasing, retry the fast-forward to origin/main.');
            } else {
                Log.output(
                    `Update the published work branch using the verified lease ${rebaseLease(plan)}, then pause for review.`,
                );
            }
            return (
                approve ??
                (interactive() && Log.confirm('Proceed with this rebase?', { default: false }))
            );
        });
        if ('reviewCommit' in result) {
            const argument =
                selection === undefined ? '' : ` ${workMergeSlugArgument(selection.slug)}`;
            Log.output(
                `Updated origin/${result.branch} at ${result.reviewCommit}. Review the PR, then run cr work merge${argument} again.`,
            );
            return;
        }
        if ('rebase' in result) {
            const { plan, stage } = result.rebase;
            if (stage === 'push') {
                throw new Error(
                    `The rebased checkout "${plan.checkout}" was retained after the guarded push failed. Inspect origin/${plan.branch} before retrying. ${String(result.error)}`,
                );
            }
            const published =
                plan.publishedTip === undefined
                    ? ''
                    : ` After continuing, update origin/${plan.branch} using the verified lease ${rebaseLease(plan)} and review the PR before merging again.`;
            throw new Error(
                `Rebase stopped in "${plan.checkout}". ${String(result.error)}\nIf a rebase is in progress, resolve conflicts and run git rebase --continue, or run git rebase --abort.${published}`,
            );
        }
        if (!result.complete) {
            const status =
                result.mainCommit === null
                    ? `Could not confirm integration of "${result.branch}" into origin/main. Check the remote main tip before retrying.`
                    : `Work "${result.branch}" was integrated into origin/main at ${result.mainCommit}. Still to do: ${result.remaining}.`;
            const linkedCheckout =
                result.mainCommit !== null && result.recovery?.path !== undefined
                    ? `Linked checkout: "${result.recovery.path}". `
                    : '';
            const recovery =
                result.mainCommit !== null && result.recovery !== undefined
                    ? `${linkedCheckout}Local ref: "refs/heads/${result.branch}". Local configuration: "branch.${result.branch}".\nResolve the blocker, then run "cr work merge --cleanup=${result.recovery.expectedTip} ${workMergeSlugArgument(result.recovery.slug)}" from local main.`
                    : result.mainCommit !== null && result.localBranchDeleted
                      ? `Resolve the blocker and remove the local Git configuration section "branch.${result.branch}" once the branch is absent.`
                      : selection === undefined
                        ? 'Resolve the blocker, switch back to the retained work branch if needed, and rerun "cr work merge".'
                        : `The linked worktree was retained. Check the remote main tip before retrying "cr work merge ${workMergeSlugArgument(selection.slug)}" from local main.`;
            throw new Error(`${status} ${String(result.error)}\n${recovery}`);
        }
        const cleanup =
            selection === undefined ? 'work branches' : 'linked worktree and work branches';
        Log.output(
            `Merged ${result.branch} into main at ${result.mainCommit} and cleaned up the ${cleanup}.`,
        );
    }
}

function rebaseLease(plan: WorkRebasePlan): string {
    return `--force-with-lease=refs/heads/${plan.branch}:${plan.publishedTip}`;
}
