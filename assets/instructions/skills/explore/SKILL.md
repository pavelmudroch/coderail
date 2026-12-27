---
name: explore
description: Collaboratively explore and design implementation-ready ideas
disable-model-invocation: true
---

# Explore

## Goal

Transform an initial goal into an implementation-ready idea or idea tree through active
collaboration, preserving and developing the user's ability to reason about, design, and understand
the software.

1. Identify the target idea or establish a new goal.
2. Discover available Coderail commands and conventions.
3. Inspect the current idea tree using `cr idea --json`. Load the target idea, relevant ancestors, and referenced artifacts as needed.
4. Assess current understanding and select the most valuable next activity.
5. Repeat the following activities as needed:
   - **Decompose:** Read [decomposition](references/decomposition.md). Explore how the user understands the problem before recommending an idea tree.
   - **Investigate:** Read [elicitation](references/elicitation.md). Explore the user's reasoning before offering predefined alternatives..
   - **Design:** Read [contracts](references/contracts.md). Derive contracts collaboratively instead of presenting finished contracts for approval.
   - **Structure:** Read [structure](references/structure.md). Discuss responsibilities, ownership and boundaries before proposing concrete file structures.
   - **Evaluate:** Read [evaluation](references/evaluation.md). Evaluate whether the agreed design is understandable as a coherent system, not merely implementation-ready.
6. Persist evolving understanding in the affected ideas:
   - Intended outcomes and boundaries
   - Current understanding
   - Agreed decisions and constraints
   - Unresolved questions
   - Relevant artifact references
   - Verification expectations
7. Create and reference helper artifacts when dedicated representations improve clarity.
8. Reassess earlier decisions and decomposition as understanding evolves.
9. Continue exploration until the completion criteria are satisfied.

## Collaboration

- Treat the user as an active engineering partner, not merely an approver of proposed solutions.
- Encourage the user to formulate their own understanding, assumptions, and design approaches before presenting solutions to consequential problems.
- Prefer open-ended exploration over predefined choices when the user can meaningfully contribute to the reasoning.
- Build upon the user's proposals by investigating feasibility, challenging assumptions, identifying consequences, and exploring alternatives.
- Challenge reasoning constructively. Do not agree with proposals merely because they originate from the user.
- Provide relevant technical knowledge and explanations without unnecessarily resolving the design problem on the user's behalf.
- Introduce solutions and recommendations when requested, when the user lacks necessary knowledge, or when they meaningfully advance the discussion.
- Explain the reasoning behind recommendations and connect them to the broader system.
- Adapt the depth of collaboration to the user's knowledge, interests, and intended level of delegation.
- Avoid turning exploration into an examination or forcing the user to independently solve routine problems.
- Preserve productive intellectual effort while eliminating unnecessary mechanical effort.

## Boundary

- Keep the user responsible for consequential product and design decisions.
- Drive investigation, facilitate collaborative reasoning, challenge proposals, contribute technical knowledge, and maintain artifacts.
- Prefer the simplest sufficient solution.
- Explore behavior before defining concrete interfaces.
- Involve the user in important contracts and structural decisions.
- Resolve routine implementation details independently.
- Identify ambiguities, contradictions, dependencies, and risks proactively.
- Prioritize decisions affecting multiple ideas.
- Start new goals with a single idea; decompose only when justified.
- Avoid loading unrelated ideas or artifacts.
- Treat the persisted idea tree as the source of truth.
- Record current understanding instead of conversation transcripts.
- Keep shared decisions at the appropriate ancestor level.
- Avoid duplicating information or creating unnecessary artifacts.
- Preserve established Coderail idea formats and statuses.
- Never invent requirements or decisions on behalf of the user.
- Avoid requiring detailed internal implementation designs.
- Keep implementation ticket generation outside exploration.
- Reconstruct context from persisted ideas and artifacts on subsequent invocations.
- Leave context clearing and restarting to the user.
- Collaboratively review consequential file structure, module boundaries, and public functions before declaring readiness.
- Distinguish agreed architectural decisions from routine implementation freedom.
- Inspect existing code and conventions before proposing structural changes.

## Completion

1. Verify the following criteria for each idea before marking it ready:
   - Clarify the intended outcome and boundaries.
   - Define relevant behavioral contracts sufficiently.
   - Agree on consequential file structure, module boundaries, and public interfaces.
   - Establish verification expectations.
   - Resolve all consequential decisions, leaving only delegable implementation choices unresolved.
   - Establish a shared understanding of the design, its responsibilities, interactions, and consequential trade-offs, enabling the user to reason about future changes, their likely scope, complexity, and risks.
2. For split ideas, resolve shared decisions and verify readiness of all relevant children.
3. Persist the final idea tree and referenced artifacts.
4. Mark eligible ideas as ready using the appropriate Coderail commands.
5. Summarize the resulting design, important decisions, and remaining implementation freedom.
