export const NO_COLOR = (Deno.env.get('NO_COLOR') ?? '') !== '';
export const NON_INTERACTIVE = (Deno.env.get('NON_INTERACTIVE') ?? '') !== '';
export const ENABLE_TRACE = (Deno.env.get('ENABLE_TRACE') ?? '') !== '';
