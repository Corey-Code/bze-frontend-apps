import {chakra, Flex, Grid} from "@chakra-ui/react";
import {LuDices, LuFlame, LuLightbulb, LuTrophy} from "react-icons/lu";
import type {ReactNode} from "react";
import {Notice, RAFFLE_POT_STORY} from "@bze/bze-ui-kit";

const STEPS: { lead: string; rest: string }[] = [
    {lead: 'Contribute', rest: 'each contribution goes into the raffle pot and gives you one entry'},
    {lead: 'Each entry gets a chance to win', rest: 'the blockchain draws it automatically, 2 blocks after you contribute'},
    {lead: 'More entries = more chances', rest: "each one is drawn on its own in consecutive blocks, and most contributions don't win"},
    {lead: 'Winners are paid from the pot', rest: 'a winning entry takes a percentage of the raffle pot'},
    {lead: 'What is left gets burned', rest: 'when the raffle ends, what remains in the pot is burned'},
];

const BENEFITS: { icon: ReactNode; title: string; text: string }[] = [
    {icon: <LuFlame/>, title: 'Support the Ecosystem', text: 'Help reduce token supply'},
    {icon: <LuDices/>, title: 'Chance to Win', text: 'Each entry is drawn on its own'},
    {icon: <LuTrophy/>, title: 'Reward Potential', text: 'Win from the raffle pot'},
];

/** What burning raffles are, how they work and why join: the raffles page section and the info dialog. */
export const RaffleInfo = () => {
    return (
        <Flex direction="column" gap="20px">
            <chakra.p m="0" fontSize="15px" lineHeight="1.6" color="hg.text.secondary">
                Burning Raffles let you <chakra.strong color="fg">contribute to a coin&apos;s raffle pot</chakra.strong>. Every contribution is an entry with <chakra.strong color="fg">a chance to win a share of the pot</chakra.strong>.
            </chakra.p>
            <Notice status="info" icon={<LuLightbulb/>}>
                {RAFFLE_POT_STORY}
            </Notice>

            <Flex direction="column" gap="12px">
                <chakra.h3 m="0" fontSize="16px" fontWeight="700">How it works</chakra.h3>
                <chakra.ol m="0" p="0" listStyleType="none" display="flex" flexDirection="column" gap="10px">
                    {STEPS.map((step, i) => (
                        <chakra.li key={step.lead} display="flex" gap="12px" alignItems="flex-start" fontSize="14px" lineHeight="1.55" color="hg.text.secondary">
                            <Flex
                                as="span"
                                aria-hidden
                                boxSize="24px"
                                flex="none"
                                align="center"
                                justify="center"
                                borderRadius="8px"
                                fontSize="12px"
                                fontWeight="700"
                                bgImage="app"
                                color="hg.buttonText"
                            >
                                {i + 1}
                            </Flex>
                            <span><chakra.strong color="fg">{step.lead}</chakra.strong> - {step.rest}</span>
                        </chakra.li>
                    ))}
                </chakra.ol>
                <chakra.p m="0" px="14px" py="10px" borderRadius="hg.md" bg="hg.inset" fontSize="13px" color="hg.text.faint">
                    Example: 5 contributions = 5 entries, each drawn in consecutive blocks after the 2-block delay
                </chakra.p>
            </Flex>

            <Grid templateColumns={{base: 'minmax(0, 1fr)', md: 'repeat(3, minmax(0, 1fr))'}} gap="12px">
                {BENEFITS.map(benefit => (
                    <Flex key={benefit.title} gap="12px" align="center" px="16px" py="14px" borderRadius="14px" bg="hg.inset">
                        <Flex
                            as="span"
                            aria-hidden
                            boxSize="36px"
                            flex="none"
                            align="center"
                            justify="center"
                            borderRadius="10px"
                            bg="app.subtle"
                            color="hg.accent"
                            css={{'& svg': {width: '18px', height: '18px'}}}
                        >
                            {benefit.icon}
                        </Flex>
                        <Flex direction="column" gap="2px" minW="0">
                            <chakra.strong fontSize="14px">{benefit.title}</chakra.strong>
                            <chakra.span fontSize="13px" color="hg.text.faint">{benefit.text}</chakra.span>
                        </Flex>
                    </Flex>
                ))}
            </Grid>
        </Flex>
    );
};
