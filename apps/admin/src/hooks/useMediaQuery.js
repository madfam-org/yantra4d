import { useEffect, useState } from 'react'

/** Tracks a CSS media query. */
export function useMediaQuery(query) {
    const [matches, setMatches] = useState(() => window.matchMedia(query).matches)

    useEffect(() => {
        const list = window.matchMedia(query)
        const onChange = (e) => setMatches(e.matches)
        list.addEventListener('change', onChange)
        return () => list.removeEventListener('change', onChange)
    }, [query])

    return matches
}
