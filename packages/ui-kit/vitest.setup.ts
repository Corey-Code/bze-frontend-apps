// Runs before every test file of this package. Most files are pure (node environment) and need
// nothing; the component and hook tests opt into jsdom with `// @vitest-environment jsdom`.
//
// For those, findBy* / waitFor get the same 5 s the apps' shared preset gives them
// (packages/vitest-preset/setup.ts): Testing Library's default of 1 s is too tight for the first
// render of a file on a CI runner that runs every package's suite at once.
// They also unmount what a test rendered, as the preset does: without Vitest globals Testing
// Library does not register its own clean-up.
if (typeof document !== 'undefined') {
    const { cleanup, configure } = await import('@testing-library/react')
    const { afterEach } = await import('vitest')
    configure({ asyncUtilTimeout: 5000 })
    afterEach(() => {
        cleanup()
    })
}

export {}
