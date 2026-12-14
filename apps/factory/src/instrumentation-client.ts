// Runs in the browser before React starts hydrating.
//
// Emotion moves every server-rendered <style data-emotion> out of <body> into <head> the moment
// its default cache is created, and that happens when `@emotion/react` is first evaluated. When that
// module only gets evaluated after hydration has started (the layout chunk arriving late, a cold
// cache, a slow connection), React's hydration cursor already points at one of those style tags,
// the tag disappears from under it and React fails with hydration error #418 and re-renders the
// whole page on the client. Evaluating `@emotion/react` here makes the move happen first, every time.
//
// The assignment is a real side effect on purpose: `@emotion/react` is marked `sideEffects: false`,
// so a bare import (or an unused binding) would be dropped from the bundle.
import { CacheProvider } from "@emotion/react"

;(globalThis as { __bzeEmotionPrimed?: unknown }).__bzeEmotionPrimed = CacheProvider
