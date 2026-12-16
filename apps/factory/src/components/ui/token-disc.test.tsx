import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ChakraProvider, defaultSystem } from '@chakra-ui/react'
import { TOKEN_LOGO_PLACEHOLDER } from '@bze/bze-ui-kit'
import { TokenDisc } from './token-disc'

const renderDisc = (props: React.ComponentProps<typeof TokenDisc>) => render(<ChakraProvider value={defaultSystem}><TokenDisc {...props} /></ChakraProvider>)

describe('TokenDisc', () => {
    it('draws the token logo when it has one', () => {
        renderDisc({ logo: 'https://cdn.example/honey.png', ticker: 'HONEY' })
        expect(screen.getByRole('img', { name: 'HONEY logo' })).toHaveAttribute('src', 'https://cdn.example/honey.png')
        expect(screen.queryByTestId('token-letter-disc')).not.toBeInTheDocument()
    })

    it.each([['an empty logo', ''], ['no logo', undefined], ['the generic placeholder', TOKEN_LOGO_PLACEHOLDER]])('draws a letter disc for %s, never an image', (_n, logo) => {
        renderDisc({ logo, ticker: 'honey' })
        expect(screen.getByTestId('token-letter-disc')).toHaveTextContent('H')
        expect(screen.queryByRole('img')).not.toBeInTheDocument()
    })

    it('falls back to the letter disc when the logo does not load', () => {
        renderDisc({ logo: 'https://cdn.example/gone.png', ticker: 'MOON' })
        fireEvent.error(screen.getByRole('img', { name: 'MOON logo' }))
        expect(screen.getByTestId('token-letter-disc')).toHaveTextContent('M')
        expect(screen.queryByRole('img')).not.toBeInTheDocument()
    })
})
