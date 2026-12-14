/** Next.js phase constant of `next build` (`PHASE_PRODUCTION_BUILD` in `next/constants`). */
export const PRODUCTION_BUILD_PHASE = 'phase-production-build';

export const USD_TOKEN_ENV = 'NEXT_PUBLIC_USDC_IBC_DENOM';

/**
 * Fails `next build` when the USD token is not configured: without it every USD value in the app
 * silently disappears. Call it from `next.config.ts` with the phase Next passes to the config
 * function. Only the production build is guarded, so `next dev` and `next start` are untouched.
 */
export function assertUsdTokenForBuild(phase: string, env: Record<string, string | undefined> = process.env): void {
    if (phase !== PRODUCTION_BUILD_PHASE) return;
    if ((env[USD_TOKEN_ENV] ?? '').trim() !== '') return;
    throw new Error(
        `${USD_TOKEN_ENV} is empty. The build refuses to run without the USD token, because the app would ship without any USD values. ` +
        `Set it in the build env of this app (the deploy build.env, or .env for a local build; .env.dist lists it).`
    );
}
