'use client';

import {Box, chakra, Flex} from '@chakra-ui/react';
import {Eyebrow, HeroGlow, PageContainer} from '@bze/bze-ui-kit';
import type {ReactNode} from 'react';

/** The bottom edge every hero band shares: the space under its text and the divider line. */
export const HERO_BAND_PB = {base: '28px', md: '36px'} as const;
export const HERO_BAND_DIVIDER = {borderBottomWidth: '1px', borderColor: 'hg.divider'} as const;

/** The band at the top of a DAO page: the half-strength glow, the eyebrow, the title and a line under it. */
export const InnerHero = ({title, subtitle}: {title: ReactNode; subtitle?: ReactNode}) => (
    <Box position="relative" overflow="hidden" {...HERO_BAND_DIVIDER}>
        <HeroGlow strength="inner" />
        <PageContainer position="relative" zIndex="1" pt={{base: '32px', md: '44px'}} pb={HERO_BAND_PB}>
            <Flex direction="column" gap="12px" data-testid="page-hero">
                <Eyebrow app="dao" iconSize={24}>BeeZee DAO</Eyebrow>
                <chakra.h1 m="0" textStyle="pageTitle" fontSize={{base: '28px', md: '36px'}}>{title}</chakra.h1>
                {subtitle && (
                    <chakra.p m="0" fontSize={{base: '15px', md: '16px'}} lineHeight="1.55" color="fg.muted" maxW="640px">{subtitle}</chakra.p>
                )}
            </Flex>
        </PageContainer>
    </Box>
);
